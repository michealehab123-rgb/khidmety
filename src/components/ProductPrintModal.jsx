import { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
    X, 
    Printer, 
    ChevronRight, 
    ChevronLeft, 
    Eye, 
    Sparkles, 
    Package, 
    Coins, 
    CheckSquare, 
    Square, 
    Maximize2, 
    Minimize2, 
    Image as ImageIcon, 
    LayoutGrid, 
    FileText, 
    Loader2 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const getProductImage = (p) => {
    if (!p) return '';
    if (Array.isArray(p.images) && p.images.length > 0 && p.images[0]) {
        return p.images[0];
    }
    if (typeof p.imageUrl === 'string' && p.imageUrl.trim()) return p.imageUrl.trim();
    if (typeof p.image === 'string' && p.image.trim()) return p.image.trim();
    return '';
};

export default function ProductPrintModal({ 
    isOpen, 
    onClose, 
    products = [], 
    stageFilter = 'الكل', 
    classFilter = '' 
}) {
    const { appSettings } = useAuth();
    const churchTitle = appSettings?.churchName || 'كنيسة السيدة العذراء مريم ببنها';
    const serviceTitle = appSettings?.schoolName || 'خدمة مدارس الأحد';

    const [viewMode, setViewMode] = useState('preview'); // 'preview' | 'slideshow'
    const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
    const [printLayout, setPrintLayout] = useState('single'); // 'single' | 'double' | 'grid'
    const [excludedProductIds, setExcludedProductIds] = useState(() => new Set());
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [onlyInStock, setOnlyInStock] = useState(false);
    const [isPreparingPrint, setIsPreparingPrint] = useState(false);
    const [printDateStr] = useState(() => new Date().toLocaleDateString('ar-EG'));

    // 1. Strict deduplication of incoming products
    const uniqueProducts = useMemo(() => {
        const seen = new Set();
        return (products || []).filter(p => {
            if (!p) return false;
            const key = p.id || `${p.name}_${p.price}_${p.createdAt || ''}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }, [products]);

    // 2. Filter products by in-stock toggle
    const filteredProducts = useMemo(() => {
        let list = uniqueProducts;
        if (onlyInStock) {
            list = list.filter(p => (Number(p.stock) || 0) > 0);
        }
        return list;
    }, [uniqueProducts, onlyInStock]);

    // 3. Products actively selected for printing
    const activePrintProducts = useMemo(() => {
        return filteredProducts.filter(p => !excludedProductIds.has(p.id));
    }, [filteredProducts, excludedProductIds]);

    if (!isOpen) return null;

    const handleClose = () => {
        setExcludedProductIds(new Set());
        setCurrentSlideIndex(0);
        onClose();
    };

    const toggleSelectAll = () => {
        if (activePrintProducts.length === filteredProducts.length) {
            setExcludedProductIds(new Set(filteredProducts.map(p => p.id)));
        } else {
            setExcludedProductIds(new Set());
        }
    };

    const toggleProductSelection = (id) => {
        setExcludedProductIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    const preloadImage = (url) => {
        return new Promise((resolve) => {
            if (!url) return resolve(false);
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(true);
            img.onerror = () => resolve(false);
            img.src = url;
        });
    };

    const handlePrint = async () => {
        if (activePrintProducts.length === 0) {
            alert('الرجاء تحديد منتج واحد على الأقل للطباعة');
            return;
        }

        setIsPreparingPrint(true);
        try {
            // Preload all product images to browser memory
            const imageUrls = activePrintProducts.map(p => getProductImage(p)).filter(Boolean);
            if (imageUrls.length > 0) {
                await Promise.all(imageUrls.map(url => preloadImage(url)));
            }

            const originalTitle = document.title;
            const stageText = stageFilter && stageFilter !== 'الكل' ? `_${stageFilter}` : '';
            const classText = classFilter ? `_${classFilter}` : '';
            document.title = `معرض_الصفات_طباعة_المنتجات${stageText}${classText}`;

            await new Promise(r => setTimeout(r, 200));

            window.print();

            document.title = originalTitle;
        } catch (err) {
            console.error('Error during print:', err);
        } finally {
            setIsPreparingPrint(false);
        }
    };

    const safeSlideIndex = activePrintProducts.length > 0
        ? Math.min(currentSlideIndex, activePrintProducts.length - 1)
        : 0;
    const currentSlideProduct = activePrintProducts[safeSlideIndex] || null;

    const nextSlide = () => {
        if (activePrintProducts.length === 0) return;
        setCurrentSlideIndex((safeSlideIndex + 1) % activePrintProducts.length);
    };

    const prevSlide = () => {
        if (activePrintProducts.length === 0) return;
        setCurrentSlideIndex((safeSlideIndex - 1 + activePrintProducts.length) % activePrintProducts.length);
    };

    const modalContent = (
        <div id="product-print-portal" dir="rtl">
            {/* Scoped CSS for Screen vs Print */}
            <style>
                {`
                @media screen {
                    .product-print-container {
                        display: none !important;
                    }
                }

                @media print {
                    /* Hide EVERYTHING in #root and the entire web application */
                    #root, 
                    nav, 
                    header, 
                    footer, 
                    .no-print,
                    .no-print * {
                        display: none !important;
                        visibility: hidden !important;
                        height: 0 !important;
                        overflow: hidden !important;
                    }

                    html, body {
                        background: white !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        width: 100% !important;
                        height: auto !important;
                        visibility: visible !important;
                    }

                    #product-print-portal {
                        display: block !important;
                        visibility: visible !important;
                        width: 100% !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                    }

                    .product-print-container {
                        display: block !important;
                        visibility: visible !important;
                        width: 100% !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                    }

                    @page {
                        size: ${printLayout === 'single' ? 'A4 landscape' : 'A4 portrait'};
                        margin: 6mm;
                    }

                    .product-slide-page {
                        page-break-after: always !important;
                        break-after: page !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        width: 100% !important;
                        height: 190mm !important;
                        max-height: 190mm !important;
                        min-height: 190mm !important;
                        display: flex !important;
                        flex-direction: column !important;
                        justify-content: space-between !important;
                        box-sizing: border-box !important;
                        padding: 16px 20px !important;
                        margin: 0 0 10mm 0 !important;
                        border: 3px solid #4f46e5 !important;
                        border-radius: 24px !important;
                        background-color: #ffffff !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }

                    .product-double-page {
                        page-break-after: always !important;
                        break-after: page !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        width: 100% !important;
                        height: 275mm !important;
                        display: flex !important;
                        flex-direction: column !important;
                        justify-content: space-between !important;
                        box-sizing: border-box !important;
                        padding: 16px !important;
                        border: 2px solid #6366f1 !important;
                        border-radius: 20px !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }

                    .product-grid-page {
                        page-break-after: always !important;
                        break-after: page !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        width: 100% !important;
                        height: 275mm !important;
                        display: flex !important;
                        flex-direction: column !important;
                        justify-content: space-between !important;
                        box-sizing: border-box !important;
                        padding: 16px !important;
                        border: 2px solid #6366f1 !important;
                        border-radius: 20px !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                }
                `}
            </style>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* 💻 SCREEN INTERFACE (Hidden when printing via .no-print) ──────── */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div className="no-print fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-start p-2 sm:p-4 md:p-6">
                <div className={`w-full ${isFullscreen ? 'fixed inset-0 z-50 rounded-none' : 'max-w-6xl rounded-3xl my-auto'} bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[96vh] transition-all`}>
                    
                    {/* Header */}
                    <div className="p-4 sm:p-6 bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-800 text-white flex flex-wrap items-center justify-between gap-4 shadow-md flex-shrink-0">
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center shadow-inner">
                                <Printer size={24} className="text-white" />
                            </div>
                            <div>
                                <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                    <span>طباعة وعرض منتجات معرض الصفات</span>
                                    <span className="text-xs bg-amber-400 text-slate-900 font-bold px-2.5 py-0.5 rounded-full shadow-sm">
                                        {activePrintProducts.length} منتج محدد
                                    </span>
                                </h2>
                                <p className="text-xs sm:text-sm text-blue-100/90 font-medium">
                                    نطاق المعاينة: {stageFilter === 'الكل' ? 'كل المراحل' : `مرحلة ${stageFilter}`} {classFilter ? ` • فصل ${classFilter}` : ' • كل الفصول'}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 mr-auto">
                            <button
                                type="button"
                                onClick={() => setIsFullscreen(prev => !prev)}
                                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
                                title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
                            >
                                {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                            </button>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="p-2.5 rounded-xl bg-white/10 hover:bg-rose-600 text-white transition-all cursor-pointer"
                                title="إغلاق"
                            >
                                <X size={20} />
                            </button>
                        </div>
                    </div>

                    {/* Controls Bar */}
                    <div className="p-3 sm:p-4 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm flex-shrink-0">
                        
                        {/* View Mode Switcher */}
                        <div className="flex items-center gap-1 bg-white dark:bg-[#1e293b] p-1 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                            <button
                                type="button"
                                onClick={() => setViewMode('preview')}
                                className={`px-3 sm:px-4 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                    viewMode === 'preview'
                                        ? 'bg-blue-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <LayoutGrid size={16} />
                                <span>معاينة وتخطيط الطباعة</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('slideshow')}
                                className={`px-3 sm:px-4 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                    viewMode === 'slideshow'
                                        ? 'bg-blue-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <Eye size={16} />
                                <span>عرض الشرائح (سلايد)</span>
                            </button>
                        </div>

                        {/* Layout Selector */}
                        {viewMode === 'preview' && (
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-600 dark:text-slate-400">تخطيط الورقة:</span>
                                <div className="flex bg-white dark:bg-[#1e293b] p-1 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                                    <button
                                        type="button"
                                        onClick={() => setPrintLayout('single')}
                                        className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                                            printLayout === 'single'
                                                ? 'bg-indigo-600 text-white shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        شريحة لكل صفحة (A4 أفقي) ✨
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPrintLayout('double')}
                                        className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                                            printLayout === 'double'
                                                ? 'bg-indigo-600 text-white shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        منتجين في الصفحة
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPrintLayout('grid')}
                                        className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                                            printLayout === 'grid'
                                                ? 'bg-indigo-600 text-white shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        4 كروت في الصفحة
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Action Buttons */}
                        <div className="flex items-center gap-3 mr-auto">
                            <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                                <input
                                    type="checkbox"
                                    checked={onlyInStock}
                                    onChange={e => setOnlyInStock(e.target.checked)}
                                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                                />
                                <span>المتوفر بالمخزون فقط</span>
                            </label>

                            <button
                                type="button"
                                disabled={isPreparingPrint}
                                onClick={handlePrint}
                                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2 rounded-xl font-black shadow-md flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                            >
                                {isPreparingPrint ? (
                                    <>
                                        <Loader2 size={18} className="animate-spin" />
                                        <span>جاري تجهيز الصور...</span>
                                    </>
                                ) : (
                                    <>
                                        <Printer size={18} />
                                        <span>طباعة الآن 🖨️</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>

                    {/* Content Area */}
                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70 dark:bg-slate-950/50">
                        {filteredProducts.length === 0 ? (
                            <div className="text-center py-20 bg-white dark:bg-[#1e293b] rounded-3xl border border-slate-200 dark:border-slate-800 p-8">
                                <Package size={48} className="mx-auto text-slate-400 mb-4 opacity-50" />
                                <h3 className="text-xl font-bold text-slate-700 dark:text-slate-300">لا توجد منتجات مطابقة للطباعة</h3>
                                <p className="text-sm text-slate-400 mt-1">تأكد من اختيار مرحلة أو فصل يحتوي على منتجات معروضة</p>
                            </div>
                        ) : viewMode === 'slideshow' ? (
                            /* ── Interactive Slideshow Mode ─────────────── */
                            <div className="max-w-4xl mx-auto flex flex-col gap-4">
                                {currentSlideProduct && (() => {
                                    const imgSrc = getProductImage(currentSlideProduct);
                                    const stockNum = Number(currentSlideProduct.stock) || 0;
                                    return (
                                        <div className="bg-white dark:bg-[#1e293b] rounded-3xl border-2 border-indigo-500/20 shadow-xl overflow-hidden flex flex-col md:flex-row p-6 md:p-8 gap-6 md:gap-8 items-center min-h-[460px]">
                                            
                                            {/* Product Image Box */}
                                            <div className="w-full md:w-1/2 aspect-square max-h-[360px] bg-slate-50 dark:bg-[#0f172a] rounded-2xl border-2 border-slate-200 dark:border-slate-700/60 p-4 flex items-center justify-center shadow-inner relative overflow-hidden group">
                                                {imgSrc ? (
                                                    <img
                                                        src={imgSrc}
                                                        alt={currentSlideProduct.name}
                                                        className="w-full h-full object-contain drop-shadow-md rounded-xl transition-transform duration-300 group-hover:scale-105"
                                                        loading="eager"
                                                    />
                                                ) : (
                                                    <div className="flex flex-col items-center justify-center text-slate-400 gap-2">
                                                        <ImageIcon size={48} />
                                                        <span className="text-xs font-bold">لا توجد صورة</span>
                                                    </div>
                                                )}
                                                <div className="absolute top-3 right-3 bg-slate-900/80 backdrop-blur-sm text-white px-3 py-1 rounded-full text-xs font-black shadow">
                                                    شريحة {safeSlideIndex + 1} من {activePrintProducts.length}
                                                </div>
                                            </div>

                                            {/* Product Info */}
                                            <div className="w-full md:w-1/2 flex flex-col justify-between self-stretch py-2">
                                                <div className="space-y-4">
                                                    <div className="flex items-center gap-2 text-xs font-bold text-blue-600 dark:text-blue-400">
                                                        <Sparkles size={16} />
                                                        <span>معرض الصفات والهدايا</span>
                                                    </div>

                                                    <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-tight">
                                                        {currentSlideProduct.name}
                                                    </h2>

                                                    {/* Badges: Price & Stock */}
                                                    <div className="flex flex-wrap items-center gap-3 pt-2">
                                                        <div className="bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black px-4 py-2.5 rounded-2xl shadow-md flex items-center gap-2 text-base sm:text-lg border border-amber-600">
                                                            <Coins size={22} className="text-slate-950" />
                                                            <span>السعر: <strong className="text-xl font-black">{currentSlideProduct.price}</strong> صفة</span>
                                                        </div>

                                                        <div className={`px-4 py-2.5 rounded-2xl font-black text-sm sm:text-base border-2 flex items-center gap-2 shadow-sm ${
                                                            stockNum > 0
                                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700'
                                                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-400 dark:border-rose-700'
                                                        }`}>
                                                            <Package size={18} />
                                                            <span>المخزون المتوفر: <strong className="text-lg">{stockNum > 0 ? `${stockNum} قطعة` : 'نفد تماماً'}</strong></span>
                                                        </div>
                                                    </div>

                                                    {/* Target info */}
                                                    <div className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                                                        <div className="text-slate-500 dark:text-slate-400">المرحلة: <span className="text-slate-800 dark:text-slate-200">{currentSlideProduct.stage || 'كل المراحل'}</span></div>
                                                        <div className="text-slate-500 dark:text-slate-400">الفصول: <span className="text-blue-600 dark:text-blue-400 font-bold">{(currentSlideProduct.assignedClasses || (currentSlideProduct.assignedClass ? [currentSlideProduct.assignedClass] : [])).join(', ') || 'متاح لجميع الفصول'}</span></div>
                                                    </div>

                                                    {/* Description */}
                                                    {currentSlideProduct.description && (
                                                        <div className="bg-blue-50/60 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 p-4 rounded-2xl">
                                                            <h4 className="text-xs font-black text-blue-700 dark:text-blue-300 mb-1 flex items-center gap-1.5">
                                                                <FileText size={14} />
                                                                الوصف والمواصفات:
                                                            </h4>
                                                            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed font-medium whitespace-pre-line">
                                                                {currentSlideProduct.description}
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Navigation buttons */}
                                                <div className="flex items-center justify-between pt-6 mt-4 border-t border-slate-100 dark:border-slate-800">
                                                    <button
                                                        type="button"
                                                        onClick={prevSlide}
                                                        className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                                                    >
                                                        <ChevronRight size={18} />
                                                        <span>السابق</span>
                                                    </button>

                                                    <span className="text-xs font-bold text-slate-500">
                                                        {safeSlideIndex + 1} من {activePrintProducts.length}
                                                    </span>

                                                    <button
                                                        type="button"
                                                        onClick={nextSlide}
                                                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                                                    >
                                                        <span>التالي</span>
                                                        <ChevronLeft size={18} />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        ) : (
                            /* ── Print Grid Selection Mode ─────────────── */
                            <div className="space-y-4">
                                <div className="bg-white dark:bg-[#1e293b] p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs sm:text-sm">
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            onClick={toggleSelectAll}
                                            className="flex items-center gap-2 font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                        >
                                            {activePrintProducts.length === filteredProducts.length ? (
                                                <>
                                                    <CheckSquare size={16} />
                                                    <span>إلغاء تحديد الكل</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Square size={16} />
                                                    <span>تحديد كل المنتجات ({filteredProducts.length})</span>
                                                </>
                                            )}
                                        </button>
                                        <span className="text-slate-400">|</span>
                                        <span className="text-slate-500">تم تحديد {activePrintProducts.length} منتج للطباعة</span>
                                    </div>

                                    <div className="text-xs text-slate-500 dark:text-slate-400">
                                        💡 اضغط على المربع لتضمين أو استبعاد أي منتج من الطباعة
                                    </div>
                                </div>

                                <div className={`grid gap-4 ${
                                    printLayout === 'single'
                                        ? 'grid-cols-1 md:grid-cols-2'
                                        : printLayout === 'double'
                                        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                                        : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                                }`}>
                                    {filteredProducts.map((p) => {
                                        const isSelected = !excludedProductIds.has(p.id);
                                        const imgSrc = getProductImage(p);
                                        const stockNum = Number(p.stock) || 0;
                                        return (
                                            <div
                                                key={`preview-${p.id}`}
                                                onClick={() => toggleProductSelection(p.id)}
                                                className={`bg-white dark:bg-[#1e293b] rounded-2xl border-2 transition-all p-4 cursor-pointer relative flex flex-col justify-between group shadow-sm ${
                                                    isSelected
                                                        ? 'border-blue-500 shadow-md ring-2 ring-blue-500/20'
                                                        : 'border-slate-200 dark:border-slate-800 opacity-60 hover:opacity-100'
                                                }`}
                                            >
                                                <div className="absolute top-3 left-3 z-10">
                                                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center transition-all ${
                                                        isSelected ? 'bg-blue-600 text-white shadow' : 'bg-slate-200 dark:bg-slate-700 text-transparent'
                                                    }`}>
                                                        ✓
                                                    </div>
                                                </div>

                                                <div className="h-44 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2 flex items-center justify-center mb-3 overflow-hidden">
                                                    {imgSrc ? (
                                                        <img
                                                            src={imgSrc}
                                                            alt={p.name}
                                                            className="max-h-full max-w-full object-contain rounded-lg group-hover:scale-105 transition-transform"
                                                            loading="eager"
                                                        />
                                                    ) : (
                                                        <ImageIcon size={32} className="text-slate-400" />
                                                    )}
                                                </div>

                                                <div className="space-y-2">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <h4 className="font-bold text-base text-slate-900 dark:text-white line-clamp-1">{p.name}</h4>
                                                        <span className="text-xs font-black px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 rounded-lg whitespace-nowrap">
                                                            {p.price} صفة
                                                        </span>
                                                    </div>

                                                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                                        <span>المخزون: <strong className={stockNum > 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}>{stockNum > 0 ? `${stockNum} قطعة` : 'نفد'}</strong></span>
                                                        <span className="truncate max-w-[120px] text-blue-600 dark:text-blue-400 font-semibold">
                                                            {(p.assignedClasses || (p.assignedClass ? [p.assignedClass] : [])).join(', ') || 'كل الفصول'}
                                                        </span>
                                                    </div>

                                                    {p.description && (
                                                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 pt-1 border-t border-slate-100 dark:border-slate-800/60">
                                                            {p.description}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* 🖨️ PRINT CONTAINER (Purely active when window.print() is fired) ── */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div className="product-print-container w-full bg-white text-slate-900" dir="rtl">
                
                {/* 1. SINGLE SLIDE PER PAGE (A4 Landscape Presentation) */}
                {printLayout === 'single' && activePrintProducts.map((p, idx) => {
                    const imgSrc = getProductImage(p);
                    const stockNum = Number(p.stock) || 0;
                    return (
                        <div
                            key={`print-single-${p.id}`}
                            className="product-slide-page"
                        >
                            {/* Slide Top Branding Header */}
                            <div className="flex items-center justify-between pb-3 border-b-2 border-indigo-900/20">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-indigo-700 text-white flex items-center justify-center font-black text-xl shadow flex-shrink-0">
                                        🛍️
                                    </div>
                                    <div className="flex flex-col">
                                        <h1 className="text-2xl font-black text-indigo-950 whitespace-nowrap">معرض الصفات والهدايا</h1>
                                        <p className="text-xs font-bold text-indigo-700 whitespace-nowrap">{serviceTitle} • {churchTitle}</p>
                                    </div>
                                </div>
                                <div>
                                    <span className="inline-block bg-indigo-100 text-indigo-950 font-black px-4 py-1.5 rounded-xl text-base border-2 border-indigo-300 whitespace-nowrap">
                                        شريحة {idx + 1} من {activePrintProducts.length}
                                    </span>
                                </div>
                            </div>

                            {/* Slide Main Body (Two Columns: Big Image + Rich Details) */}
                            <div className="flex-1 flex items-center justify-between gap-8 py-4 overflow-hidden">
                                
                                {/* Product Image Container */}
                                <div className="w-[48%] h-full max-h-[125mm] bg-white rounded-3xl border-2 border-slate-300 p-4 flex items-center justify-center shadow-sm">
                                    {imgSrc ? (
                                        <img
                                            src={imgSrc}
                                            alt={p.name}
                                            className="w-full h-full object-contain max-h-[115mm] rounded-2xl"
                                        />
                                    ) : (
                                        <div className="text-slate-400 font-bold text-lg flex flex-col items-center gap-2">
                                            <ImageIcon size={64} />
                                            <span>صورة المنتج</span>
                                        </div>
                                    )}
                                </div>

                                {/* Product Information */}
                                <div className="w-[48%] flex flex-col justify-center space-y-4">
                                    <div>
                                        <span className="text-xs font-black text-indigo-800 bg-indigo-100 px-3 py-1 rounded-lg border border-indigo-200 whitespace-nowrap">
                                            منتج متاح بالمعرض
                                        </span>
                                        <h2 className="text-3xl font-extrabold text-slate-900 mt-2 leading-tight">
                                            {p.name}
                                        </h2>
                                    </div>

                                    {/* Price and Stock Badges - Large & High Contrast */}
                                    <div className="flex items-center gap-3">
                                        <div className="bg-amber-400 text-slate-950 font-black px-5 py-3 rounded-2xl shadow-sm text-xl border-2 border-amber-600 flex items-center gap-2 whitespace-nowrap">
                                            <span>🪙 السعر:</span>
                                            <span className="text-2xl font-black">{p.price}</span>
                                            <span>صفة</span>
                                        </div>

                                        <div className={`px-5 py-3 rounded-2xl text-xl font-black border-2 flex items-center gap-2 whitespace-nowrap ${
                                            stockNum > 0
                                                ? 'bg-emerald-100 text-emerald-950 border-emerald-500'
                                                : 'bg-rose-100 text-rose-950 border-rose-500'
                                        }`}>
                                            <span>📦 المخزون:</span>
                                            <span className="text-2xl font-black">{stockNum > 0 ? `${stockNum} قطعة` : 'نفد تماماً'}</span>
                                        </div>
                                    </div>

                                    {/* Target info */}
                                    <div className="bg-slate-100 p-3.5 rounded-2xl border-2 border-slate-300 text-slate-900 space-y-1">
                                        <div className="font-bold text-sm">
                                            المرحلة المستهدفة: <span className="text-indigo-900 font-black">{p.stage || 'كل المراحل'}</span>
                                        </div>
                                        <div className="font-bold text-sm">
                                            الفصول المتاحة: <span className="text-indigo-900 font-black">{(p.assignedClasses || (p.assignedClass ? [p.assignedClass] : [])).join(', ') || 'متاح لجميع الفصول'}</span>
                                        </div>
                                    </div>

                                    {/* Description (if exists) */}
                                    {p.description && (
                                        <div className="bg-blue-50 p-3.5 rounded-2xl border-2 border-blue-200">
                                            <div className="font-black text-xs text-blue-950 mb-1">وصف ومواصفات الهدية:</div>
                                            <p className="text-sm text-slate-900 font-bold leading-relaxed whitespace-pre-line line-clamp-4">
                                                {p.description}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Slide Footer */}
                            <div className="flex items-center justify-between pt-2 border-t border-indigo-900/15 text-xs font-bold text-slate-600">
                                <span className="whitespace-nowrap">{churchTitle} • {serviceTitle}</span>
                                <span className="whitespace-nowrap">تاريخ الطباعة: {printDateStr}</span>
                            </div>
                        </div>
                    );
                })}

                {/* 2. DOUBLE PRODUCTS PER PAGE */}
                {printLayout === 'double' && (
                    <div>
                        {Array.from({ length: Math.ceil(activePrintProducts.length / 2) }).map((_, pageIdx) => {
                            const pair = activePrintProducts.slice(pageIdx * 2, pageIdx * 2 + 2);
                            return (
                                <div
                                    key={`print-double-page-${pageIdx}`}
                                    className="product-double-page mb-6"
                                >
                                    <div className="flex justify-between items-center pb-2 border-b-2 border-indigo-900/20">
                                        <h3 className="font-black text-lg text-indigo-950 whitespace-nowrap">معرض الصفات والهدايا • {churchTitle}</h3>
                                        <span className="text-sm font-bold text-indigo-900 bg-indigo-50 px-3 py-1 rounded-lg border border-indigo-200 whitespace-nowrap">صفحة {pageIdx + 1}</span>
                                    </div>

                                    <div className="flex-1 flex flex-col gap-4 py-3">
                                        {pair.map(p => {
                                            const imgSrc = getProductImage(p);
                                            const stockNum = Number(p.stock) || 0;
                                            return (
                                                <div key={`double-${p.id}`} className="flex-1 border-2 border-slate-300 rounded-2xl p-4 flex items-center gap-6 bg-slate-50">
                                                    <div className="w-1/3 h-full max-h-[100mm] bg-white rounded-xl border border-slate-300 p-2 flex items-center justify-center">
                                                        {imgSrc ? (
                                                            <img
                                                                src={imgSrc}
                                                                alt={p.name}
                                                                className="max-h-full max-w-full object-contain"
                                                            />
                                                        ) : (
                                                            <ImageIcon size={36} className="text-slate-300" />
                                                        )}
                                                    </div>
                                                    <div className="w-2/3 space-y-2">
                                                        <h4 className="text-2xl font-black text-slate-900">{p.name}</h4>
                                                        <div className="flex items-center gap-3">
                                                            <span className="bg-amber-400 text-slate-950 font-black px-4 py-1.5 rounded-xl text-lg border border-amber-600 whitespace-nowrap">
                                                                {p.price} صفة
                                                            </span>
                                                            <span className={`font-black px-3 py-1.5 rounded-xl text-sm border whitespace-nowrap ${
                                                                stockNum > 0 ? 'bg-emerald-100 text-emerald-950 border-emerald-500' : 'bg-rose-100 text-rose-950 border-rose-500'
                                                            }`}>
                                                                المخزون: {stockNum > 0 ? `${stockNum} قطعة` : 'نفد'}
                                                            </span>
                                                        </div>
                                                        <div className="text-xs font-bold text-slate-700">
                                                            الفصول: {(p.assignedClasses || (p.assignedClass ? [p.assignedClass] : [])).join(', ') || 'كل الفصول'}
                                                        </div>
                                                        {p.description && (
                                                            <p className="text-xs text-slate-800 font-medium line-clamp-3 bg-white p-2 rounded-lg border border-slate-200">{p.description}</p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="text-center text-xs font-bold text-slate-500 pt-2 border-t border-slate-200 whitespace-nowrap">
                                        {churchTitle} • {serviceTitle} • معرض الصفات
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* 3. FOUR PRODUCTS PER PAGE */}
                {printLayout === 'grid' && (
                    <div>
                        {Array.from({ length: Math.ceil(activePrintProducts.length / 4) }).map((_, pageIdx) => {
                            const group = activePrintProducts.slice(pageIdx * 4, pageIdx * 4 + 4);
                            return (
                                <div
                                    key={`print-grid-page-${pageIdx}`}
                                    className="product-grid-page mb-6"
                                >
                                    <div className="flex justify-between items-center pb-2 border-b-2 border-indigo-900/20 mb-3">
                                        <h3 className="font-black text-lg text-indigo-950 whitespace-nowrap">كتالوج معرض الصفات • {churchTitle}</h3>
                                        <span className="text-sm font-bold text-indigo-900 bg-indigo-50 px-3 py-1 rounded-lg border border-indigo-200 whitespace-nowrap">صفحة {pageIdx + 1}</span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3 flex-1">
                                        {group.map(p => {
                                            const imgSrc = getProductImage(p);
                                            const stockNum = Number(p.stock) || 0;
                                            return (
                                                <div key={`grid-${p.id}`} className="border-2 border-slate-300 rounded-2xl p-3 flex flex-col justify-between bg-white">
                                                    <div className="h-32 bg-slate-50 rounded-xl p-2 flex items-center justify-center mb-2 border border-slate-200">
                                                        {imgSrc ? (
                                                            <img
                                                                src={imgSrc}
                                                                alt={p.name}
                                                                className="max-h-full max-w-full object-contain"
                                                            />
                                                        ) : (
                                                            <ImageIcon size={28} className="text-slate-300" />
                                                        )}
                                                    </div>
                                                    <div className="space-y-1.5">
                                                        <h5 className="font-black text-base text-slate-900 line-clamp-1">{p.name}</h5>
                                                        <div className="flex items-center justify-between">
                                                            <span className="bg-amber-400 text-slate-950 font-black px-2.5 py-1 rounded-lg text-sm border border-amber-600 whitespace-nowrap">
                                                                {p.price} صفة
                                                            </span>
                                                            <span className={`text-xs font-bold px-2 py-0.5 rounded border whitespace-nowrap ${
                                                                stockNum > 0 ? 'bg-emerald-100 text-emerald-950 border-emerald-400' : 'bg-rose-100 text-rose-950 border-rose-400'
                                                            }`}>
                                                                مخزون: {stockNum}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-slate-600 font-bold truncate">
                                                            {(p.assignedClasses || (p.assignedClass ? [p.assignedClass] : [])).join(', ') || 'كل الفصول'}
                                                        </div>
                                                        {p.description && (
                                                            <p className="text-[11px] text-slate-700 line-clamp-2">{p.description}</p>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="text-center text-xs font-bold text-slate-500 pt-2 border-t border-slate-200 mt-3 whitespace-nowrap">
                                        {churchTitle} • {serviceTitle} • معرض الصفات
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}

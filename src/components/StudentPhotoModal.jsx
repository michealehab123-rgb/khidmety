import { useState, useRef, useEffect } from 'react';
import { 
  X, Camera, Check, Loader2, User, Trash2, ZoomIn, ZoomOut, 
  RotateCcw, RotateCw, Move, Crop, Maximize2, Plus, Sparkles 
} from 'lucide-react';
import { doc, updateDoc, deleteField, db } from '../firebase';

/**
 * StudentPhotoModal
 * ─────────────────────────────────────────────────────────────────────────────
 * مودال عرض وتكبير وضبط أبعاد وقص صورة المخدوم
 * 
 * الميزات:
 * 1. عرض الصورة بحجم كبير ونقي مع بيانات المخدوم.
 * 2. أداة تفاعلية متقدمة لقص وضبط الأبعاد (تحريك، تقريب، تدوير، ملء/احتواء).
 * 3. إمكانية ضبط وتعديل الصورة الحالية أو رفع صورة جديدة من الجهاز/الكاميرا.
 * 4. حفظ مباشر في Firestore مع تحديث فوري للحالة.
 */
export default function StudentPhotoModal({
  isOpen,
  onClose,
  student,
  onPhotoUpdated,
  canEdit = true
}) {
  const [isCropping, setIsCropping] = useState(false);
  const [selectedImageSrc, setSelectedImageSrc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef(null);

  // Crop / Transform States
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState('contain'); // 'contain' prevents any auto-crop!
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Reset internal states whenever the modal opens or the student changes
  useEffect(() => {
    if (isOpen) {
      setIsCropping(false);
      setSelectedImageSrc(null);
      setZoom(1);
      setPosition({ x: 0, y: 0 });
      setRotation(0);
      setFitMode('contain');
      setSuccessMsg('');
      setErrorMsg('');
    }
  }, [isOpen, student?.id]);

  if (!isOpen || !student) return null;

  // Handle file picker selection
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrorMsg('يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP) 🖼️');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('حجم الصورة كبير جداً، يرجى اختيار صورة أقل من 15 ميجابايت ⚠️');
      return;
    }

    setErrorMsg('');
    setSuccessMsg('');

    const reader = new FileReader();
    reader.onload = (event) => {
      setSelectedImageSrc(event.target.result);
      setIsCropping(true);
      setZoom(1);
      setPosition({ x: 0, y: 0 });
      setRotation(0);
      setFitMode('contain'); // Default to contain so nothing gets cropped badly!
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Switch existing photo to crop mode for dimension re-adjustment
  const handleEditCurrentPhoto = () => {
    if (!student.photoUrl) return;
    setSelectedImageSrc(student.photoUrl);
    setIsCropping(true);
    setZoom(1);
    setPosition({ x: 0, y: 0 });
    setRotation(0);
    setFitMode('contain');
    setErrorMsg('');
    setSuccessMsg('');
  };

  // Mouse drag handlers
  const handleMouseDown = (e) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    setPosition({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Touch drag handlers for mobile devices
  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      setIsDragging(true);
      setDragStart({
        x: e.touches[0].clientX - position.x,
        y: e.touches[0].clientY - position.y
      });
    }
  };

  const handleTouchMove = (e) => {
    if (isDragging && e.touches.length === 1) {
      setPosition({
        x: e.touches[0].clientX - dragStart.x,
        y: e.touches[0].clientY - dragStart.y
      });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };

  // Rotate 90 degrees clockwise
  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  // Reset transform
  const handleResetTransform = () => {
    setZoom(1);
    setPosition({ x: 0, y: 0 });
    setRotation(0);
    setFitMode('contain');
  };

  // Crop & Save to Firestore
  const handleSaveCrop = async () => {
    if (!selectedImageSrc || !student.id) return;
    setSaving(true);
    setErrorMsg('');

    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        const OUTPUT_SIZE = 600; // High resolution square canvas
        const FRAME_SIZE = 260; // Preview container dimension in px
        const scaleFactor = OUTPUT_SIZE / FRAME_SIZE;

        canvas.width = OUTPUT_SIZE;
        canvas.height = OUTPUT_SIZE;
        const ctx = canvas.getContext('2d');

        // Clean white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

        const aspect = img.width / img.height;
        let drawW, drawH;

        if (fitMode === 'contain') {
          if (aspect > 1) {
            drawW = FRAME_SIZE;
            drawH = FRAME_SIZE / aspect;
          } else {
            drawH = FRAME_SIZE;
            drawW = FRAME_SIZE * aspect;
          }
        } else {
          if (aspect > 1) {
            drawH = FRAME_SIZE;
            drawW = FRAME_SIZE * aspect;
          } else {
            drawW = FRAME_SIZE;
            drawH = FRAME_SIZE / aspect;
          }
        }

        const finalW = drawW * zoom * scaleFactor;
        const finalH = drawH * zoom * scaleFactor;

        const centerX = OUTPUT_SIZE / 2 + position.x * scaleFactor;
        const centerY = OUTPUT_SIZE / 2 + position.y * scaleFactor;

        ctx.save();
        ctx.translate(centerX, centerY);
        if (rotation !== 0) {
          ctx.rotate((rotation * Math.PI) / 180);
        }
        ctx.drawImage(img, -finalW / 2, -finalH / 2, finalW, finalH);
        ctx.restore();

        const croppedBase64 = canvas.toDataURL('image/jpeg', 0.88);

        // Save to Firestore
        await updateDoc(doc(db, 'students', student.id), {
          photoUrl: croppedBase64
        });

        if (onPhotoUpdated) {
          onPhotoUpdated(croppedBase64);
        }

        setSuccessMsg('تم حفظ وتحديث صورة المخدوم بنجاح! ✨');
        setTimeout(() => {
          setSuccessMsg('');
          setIsCropping(false);
          setSelectedImageSrc(null);
          setSaving(false);
        }, 1200);
      };

      img.onerror = () => {
        setErrorMsg('فشل في قراءة ملف الصورة، حاول اختيار صورة أخرى');
        setSaving(false);
      };

      img.src = selectedImageSrc;
    } catch (err) {
      console.error('Error saving student photo:', err);
      setErrorMsg('حدث خطأ أثناء حفظ الصورة');
      setSaving(false);
    }
  };

  // Delete photo from Firestore
  const handleDeletePhoto = async () => {
    if (!student.id || !student.photoUrl) return;
    if (!window.confirm(`هل أنت متأكد من حذف الصورة الشخصية للمخدوم "${student.name}"؟`)) {
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'students', student.id), {
        photoUrl: deleteField()
      });

      if (onPhotoUpdated) {
        onPhotoUpdated(null);
      }

      setSuccessMsg('تم حذف الصورة بنجاح 🗑️');
      setTimeout(() => {
        setSuccessMsg('');
        setSaving(false);
        onClose();
      }, 1000);
    } catch (err) {
      console.error('Error deleting student photo:', err);
      setErrorMsg('حدث خطأ أثناء حذف الصورة');
      setSaving(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-md bg-white dark:bg-[#1e293b] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/60 overflow-hidden max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div>
            <h3 className="text-lg font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              {isCropping ? (
                <>
                  <Crop size={20} className="text-blue-500" />
                  <span>تعديل وضبط أبعاد الصورة ✂️</span>
                </>
              ) : (
                <>
                  <Camera size={20} className="text-blue-500" />
                  <span>صورة المخدوم 🖼️</span>
                </>
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5">
              {student.name} • <span className="text-blue-500 font-mono">#{student.code}</span>
              {student.assignedClass && (
                <span className="text-slate-400 dark:text-slate-500"> ({student.assignedClass})</span>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            title="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* Hidden File Input */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="image/*"
          className="hidden"
        />

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900/50 flex-1">
          
          {/* ════════════ MODE 1: Interactive Cropper & Dimension Adjuster ════════════ */}
          {isCropping && selectedImageSrc ? (
            <div className="w-full flex flex-col items-center gap-4 animate-in fade-in duration-200">
              <div className="text-center px-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5">
                  <Move size={14} className="text-blue-500 animate-pulse" />
                  <span>اسحب الصورة للتحريك • اضبط الحجم والتدوير بالأسفل</span>
                </span>
              </div>

              {/* Interactive Crop Circular Frame */}
              <div
                className="relative w-[260px] h-[260px] rounded-full overflow-hidden border-4 border-blue-500 shadow-2xl bg-slate-900 flex items-center justify-center cursor-move select-none touch-none group"
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              >
                <img
                  src={selectedImageSrc}
                  alt="Crop preview"
                  draggable={false}
                  className="max-w-none transition-transform duration-75 select-none pointer-events-none"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: fitMode,
                    transform: `translate(${position.x}px, ${position.y}px) rotate(${rotation}deg) scale(${zoom})`,
                    transformOrigin: 'center'
                  }}
                />
                
                {/* Visual Circular Overlay Guide */}
                <div className="absolute inset-0 rounded-full border-2 border-white/40 pointer-events-none shadow-inner" />
              </div>

              {/* Display Mode Toggles & Controls */}
              <div className="w-full bg-white dark:bg-[#1e293b] p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm space-y-3.5">
                
                {/* Fit Mode Buttons */}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFitMode('contain');
                      setPosition({ x: 0, y: 0 });
                      setZoom(1);
                    }}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                      fitMode === 'contain'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    <Maximize2 size={14} />
                    <span>إظهار كاملة (بدون قص) 🖼️</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFitMode('cover');
                      setPosition({ x: 0, y: 0 });
                      setZoom(1);
                    }}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                      fitMode === 'cover'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    <Crop size={14} />
                    <span>ملء الإطار بالكامل ✂️</span>
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 pt-1">
                  <span className="flex items-center gap-1">
                    <ZoomIn size={14} className="text-blue-500" />
                    <span>التحكم بالحجم والتقريب:</span>
                  </span>
                  <span className="text-blue-600 dark:text-blue-400 font-mono font-black">{Math.round(zoom * 100)}%</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setZoom((prev) => Math.max(0.3, Number((prev - 0.15).toFixed(2))))}
                    className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300 transition-colors"
                    title="تصغير"
                  >
                    <ZoomOut size={16} />
                  </button>

                  <input
                    type="range"
                    min="0.3"
                    max="3"
                    step="0.05"
                    value={zoom}
                    onChange={(e) => setZoom(parseFloat(e.target.value))}
                    className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-600 dark:accent-blue-500"
                  />

                  <button
                    type="button"
                    onClick={() => setZoom((prev) => Math.min(3, Number((prev + 0.15).toFixed(2))))}
                    className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300 transition-colors"
                    title="تكبير"
                  >
                    <ZoomIn size={16} />
                  </button>
                </div>

                {/* Rotation & Reset Row */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleRotate}
                    className="flex-1 py-1.5 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
                    title="تدوير الصورة 90 درجة"
                  >
                    <RotateCw size={14} className="text-blue-500" />
                    <span>تدوير 90° ({rotation}°)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetTransform}
                    className="py-1.5 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1 transition-colors"
                    title="استعادة الوضع الأصلي"
                  >
                    <RotateCcw size={14} />
                    <span>استعادة</span>
                  </button>
                </div>
              </div>

              {/* Crop Action Buttons */}
              <div className="w-full flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveCrop}
                  disabled={saving}
                  className="flex-1 py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-2xl shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 text-sm cursor-pointer"
                >
                  {saving ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>جاري حفظ وقص الصورة...</span>
                    </>
                  ) : (
                    <>
                      <Check size={18} />
                      <span>اعتماد وحفظ الصورة ✨</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsCropping(false);
                    setSelectedImageSrc(null);
                  }}
                  disabled={saving}
                  className="py-3 px-4 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-2xl text-xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          ) : (
            /* ════════════ MODE 2: Large Photo Preview Lightbox ════════════ */
            <div className="w-full flex flex-col items-center animate-in fade-in duration-200">
              
              {/* Image Preview or Placeholder */}
              <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-3xl overflow-hidden border-4 border-white dark:border-slate-700 shadow-2xl bg-gradient-to-tr from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center group">
                {student.photoUrl ? (
                  <img
                    src={student.photoUrl}
                    alt={student.name}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-center p-6 text-slate-400 dark:text-slate-500">
                    <div className="w-24 h-24 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center mb-3 text-slate-400">
                      <User size={56} />
                    </div>
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      لا توجد صورة مسجلة للمخدوم
                    </span>
                  </div>
                )}

                {/* Floating edit button overlay on image */}
                {canEdit && student.photoUrl && (
                  <button
                    type="button"
                    onClick={handleEditCurrentPhoto}
                    className="absolute top-3 left-3 bg-black/60 hover:bg-black/80 backdrop-blur-md text-white p-2.5 rounded-2xl shadow-lg transition-all active:scale-95 flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                    title="تعديل وضبط أبعاد الصورة الحالية"
                  >
                    <Crop size={14} className="text-amber-400" />
                    <span>ضبط الأبعاد</span>
                  </button>
                )}
              </div>

              {/* Action Buttons for Servant/Admin */}
              {canEdit && (
                <div className="mt-6 w-full flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={saving}
                    className="w-full py-3.5 px-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-2xl shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 text-sm cursor-pointer"
                  >
                    <Camera size={18} />
                    <span>{student.photoUrl ? 'تغيير / رفع صورة جديدة 📸' : 'إضافة ورفع صورة للمخدوم 📸'}</span>
                  </button>

                  {student.photoUrl && (
                    <div className="grid grid-cols-2 gap-2 w-full">
                      <button
                        type="button"
                        onClick={handleEditCurrentPhoto}
                        disabled={saving}
                        className="py-2.5 px-3 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-amber-200 dark:border-amber-800/40 cursor-pointer disabled:opacity-50"
                      >
                        <Crop size={14} />
                        <span>ضبط الأبعاد والقص</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDeletePhoto}
                        disabled={saving}
                        className="py-2.5 px-3 bg-rose-50 dark:bg-rose-955/35 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-rose-200 dark:border-rose-900/40 cursor-pointer disabled:opacity-50"
                      >
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        <span>حذف الصورة</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Feedback Messages */}
          {successMsg && (
            <div className="mt-4 w-full flex items-center gap-2 text-xs font-black text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 animate-in fade-in">
              <Check size={16} />
              <span>{successMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="mt-4 w-full text-xs font-black text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-955/40 px-4 py-2.5 rounded-2xl border border-rose-200 dark:border-rose-800/60 animate-in fade-in">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-white dark:bg-[#1e293b] border-t border-slate-100 dark:border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-5 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}

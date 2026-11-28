import React, { useState, useEffect, useRef } from 'react';
import {
  Building2,
  BookOpen,
  Image,
  Save,
  CheckCircle,
  AlertTriangle,
  Loader2,
  Eye,
  Hash,
  RefreshCw,
  Share2,
  Globe,
  MapPin,
  Phone,
  Plus,
  Trash2,
  MessageCircle
} from 'lucide-react';
import { db, doc, getDoc, setDoc } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { logAuditEvent, AUDIT_CATEGORIES } from '../services/auditLogger';

const CURRENT_YEAR = new Date().getFullYear();
const ACADEMIC_YEARS = Array.from({ length: 5 }, (_, i) => {
  const y = CURRENT_YEAR - 1 + i;
  return `${y}/${y + 1}`;
});

const IMGBB_API_KEY = import.meta.env.VITE_IMGBB_API_KEY || '';

const sanitizeExternalUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^(https?:\/\/|mailto:|tel:|\/)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

const sanitizeWhatsAppUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (!/[a-zA-Z]/.test(trimmed) && digits.length >= 8) {
    const waDigits = digits.startsWith('01') && digits.length === 11
      ? `2${digits}`
      : digits.startsWith('0020')
      ? digits.slice(2)
      : digits;
    return `https://wa.me/${waDigits}`;
  }
  return sanitizeExternalUrl(trimmed);
};

const compressLogoToDataUrl = (file, maxWidth = 320, maxHeight = 320) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new window.Image();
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
        } else if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

const DEFAULT_INFO = {
  churchName: '',
  schoolName: '',
  academicYear: `${CURRENT_YEAR}/${CURRENT_YEAR + 1}`,
  logoUrl: '',
};

const DEFAULT_SOCIAL = {
  facebook: '',
  youtube: '',
  instagram: '',
  website: '',
  mapsUrl: '',
  phoneNumbers: [],
  whatsappLinks: [],
};

export default function GeneralInfoSettingsTab() {
  const { isGeneralAdmin, servant, user } = useAuth();
  // ── General Info State ──
  const [info, setInfo] = useState(DEFAULT_INFO);
  const [social, setSocial] = useState(DEFAULT_SOCIAL);
  const [loading, setLoading] = useState(Boolean(isGeneralAdmin));
  const [savingInfo, setSavingInfo] = useState(false);
  const [savingSocial, setSavingSocial] = useState(false);
  const [infoMsg, setInfoMsg] = useState(null);
  const [socialMsg, setSocialMsg] = useState(null);

  // ── Logo Upload State ──
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoPreview, setLogoPreview] = useState('');
  const [showLogoPreview, setShowLogoPreview] = useState(false);
  const logoFileRef = useRef(null);

  // ── Fetch settings/general_info on mount ──
  useEffect(() => {
    if (!isGeneralAdmin) return;
    const fetchSettings = async () => {
      try {
        const docSnap = await getDoc(doc(db, 'settings', 'general_info'));
        if (docSnap.exists()) {
          const data = docSnap.data();
          setInfo({
            churchName: data.churchName || '',
            schoolName: data.schoolName || data.serviceName || '',
            academicYear: data.academicYear || DEFAULT_INFO.academicYear,
            logoUrl: data.logoUrl || '',
          });
          setLogoPreview(data.logoUrl || '');
          if (data.socialLinks) {
            let wList = Array.isArray(data.socialLinks.whatsappLinks) ? data.socialLinks.whatsappLinks : [];
            // Backward compatibility with single whatsapp link
            if (wList.length === 0 && data.socialLinks.whatsapp) {
              wList = [{ id: 'default', title: 'واتساب الكنيسة', url: data.socialLinks.whatsapp }];
            }

            setSocial({
              facebook: data.socialLinks.facebook || '',
              youtube: data.socialLinks.youtube || '',
              instagram: data.socialLinks.instagram || '',
              website: data.socialLinks.website || '',
              mapsUrl: data.socialLinks.mapsUrl || '',
              phoneNumbers: Array.isArray(data.socialLinks.phoneNumbers) ? data.socialLinks.phoneNumbers : [],
              whatsappLinks: wList,
            });
          }
        }
      } catch (err) {
        console.error('Error fetching general_info settings:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [isGeneralAdmin]);

  // ── Upload logo to imgbb (with compressed Data-URL fallback if API key is unset) ──
  const handleLogoUpload = async (file) => {
    if (!isGeneralAdmin || !file) return;
    if (!file.type.startsWith('image/')) {
      setInfoMsg({ type: 'error', text: 'يرجى اختيار ملف صورة صالحة 🖼️' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setInfoMsg({ type: 'error', text: 'حجم الصورة كبير جداً، اختر صورة أقل من 10 ميجابايت ⚠️' });
      return;
    }

    setLogoUploading(true);
    setInfoMsg({ type: 'info', text: IMGBB_API_KEY ? 'جاري رفع الشعار على imgbb...' : 'جاري ضغط وتجهيز الشعار محلياً...' });

    try {
      let uploadedUrl = '';

      if (IMGBB_API_KEY) {
        const formData = new FormData();
        formData.append('image', file);

        const response = await fetch(
          `https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`,
          { method: 'POST', body: formData }
        );

        const result = await response.json();
        if (result.success) {
          uploadedUrl = result.data.url;
        } else {
          throw new Error(result.error?.message || 'فشل رفع الصورة على imgbb');
        }
      } else {
        uploadedUrl = await compressLogoToDataUrl(file, 320, 320);
      }

      setInfo(prev => ({ ...prev, logoUrl: uploadedUrl }));
      setLogoPreview(uploadedUrl);
      setShowLogoPreview(true);
      setInfoMsg({ type: 'success', text: 'تم تجهيز الشعار بنجاح! اضغط "حفظ الهوية العامة" لتأكيد التغييرات ✅' });
    } catch (err) {
      console.error('Logo upload error:', err);
      setInfoMsg({ type: 'error', text: `فشل رفع الشعار: ${err.message}` });
    } finally {
      setLogoUploading(false);
      if (logoFileRef.current) logoFileRef.current.value = '';
    }
  };

  // ── Save General Info ──
  const handleSaveInfo = async () => {
    if (!isGeneralAdmin || savingInfo) return;
    setSavingInfo(true);
    setInfoMsg({ type: 'info', text: 'جاري حفظ الإعدادات العامة...' });
    try {
      const cleanedChurchName = info.churchName.trim();
      const cleanedSchoolName = info.schoolName.trim();
      const cleanedLogoUrl = /^(javascript|vbscript):/i.test(info.logoUrl.trim()) ? '' : info.logoUrl.trim();

      await setDoc(doc(db, 'settings', 'general_info'), {
        churchName: cleanedChurchName,
        schoolName: cleanedSchoolName,
        serviceName: cleanedSchoolName,
        academicYear: info.academicYear,
        logoUrl: cleanedLogoUrl,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      logAuditEvent({
        action: 'تحديث الهوية العامة للمنصة',
        category: AUDIT_CATEGORIES.SETTINGS,
        details: `الكنيسة: ${cleanedChurchName || '—'} | الخدمة: ${cleanedSchoolName || '—'} | العام: ${info.academicYear}`,
        performerName: servant?.name || user?.email || 'الأمين العام',
        performerId: servant?.id || user?.uid || 'admin',
        performerRole: 'أمين عام'
      });

      setInfoMsg({ type: 'success', text: 'تم حفظ الهوية العامة للمنصة بنجاح! ✅' });
    } catch (err) {
      console.error('Error saving general info:', err);
      setInfoMsg({ type: 'error', text: `فشل الحفظ: ${err.message}` });
    } finally {
      setSavingInfo(false);
    }
  };

  // ── Phone Numbers Handlers ──
  const handleAddPhone = () => {
    setSocial(prev => ({
      ...prev,
      phoneNumbers: [
        ...prev.phoneNumbers,
        { id: Date.now().toString(), title: '', number: '' }
      ]
    }));
  };

  const handleUpdatePhone = (id, field, value) => {
    setSocial(prev => ({
      ...prev,
      phoneNumbers: prev.phoneNumbers.map(p => p.id === id ? { ...p, [field]: value } : p)
    }));
  };

  const handleRemovePhone = (id) => {
    setSocial(prev => ({
      ...prev,
      phoneNumbers: prev.phoneNumbers.filter(p => p.id !== id)
    }));
  };

  // ── WhatsApp Links Handlers ──
  const handleAddWhatsApp = () => {
    setSocial(prev => ({
      ...prev,
      whatsappLinks: [
        ...prev.whatsappLinks,
        { id: Date.now().toString(), title: '', url: '' }
      ]
    }));
  };

  const handleUpdateWhatsApp = (id, field, value) => {
    setSocial(prev => ({
      ...prev,
      whatsappLinks: prev.whatsappLinks.map(w => w.id === id ? { ...w, [field]: value } : w)
    }));
  };

  const handleRemoveWhatsApp = (id) => {
    setSocial(prev => ({
      ...prev,
      whatsappLinks: prev.whatsappLinks.filter(w => w.id !== id)
    }));
  };

  // ── Save Social Links ──
  const handleSaveSocial = async () => {
    if (!isGeneralAdmin || savingSocial) return;
    setSavingSocial(true);
    setSocialMsg({ type: 'info', text: 'جاري حفظ لينكات التواصل...' });
    try {
      // Filter out empty phone items
      const cleanPhones = social.phoneNumbers
        .map(p => ({ ...p, title: p.title?.trim() || 'هاتف الكنيسة', number: p.number?.trim() || '' }))
        .filter(p => Boolean(p.number));

      // Filter and sanitize whatsapp items
      const cleanWhatsApp = social.whatsappLinks
        .map(w => ({ ...w, title: w.title?.trim() || 'واتساب الكنيسة', url: sanitizeWhatsAppUrl(w.url) }))
        .filter(w => Boolean(w.url));

      const sanitizedLinks = {
        facebook: sanitizeExternalUrl(social.facebook),
        youtube: sanitizeExternalUrl(social.youtube),
        instagram: sanitizeExternalUrl(social.instagram),
        website: sanitizeExternalUrl(social.website),
        mapsUrl: sanitizeExternalUrl(social.mapsUrl),
        phoneNumbers: cleanPhones,
        whatsappLinks: cleanWhatsApp,
        // Backward compatibility: first whatsapp link
        whatsapp: cleanWhatsApp[0]?.url || '',
      };

      await setDoc(doc(db, 'settings', 'general_info'), {
        socialLinks: sanitizedLinks,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      setSocial(sanitizedLinks);
      logAuditEvent({
        action: 'تحديث روابط وأرقام التواصل للكنيسة',
        category: AUDIT_CATEGORIES.SETTINGS,
        details: `عدد الهواتف: ${cleanPhones.length} | روابط واتساب: ${cleanWhatsApp.length}`,
        performerName: servant?.name || user?.email || 'الأمين العام',
        performerId: servant?.id || user?.uid || 'admin',
        performerRole: 'أمين عام'
      });

      setSocialMsg({ type: 'success', text: 'تم حفظ لينكات التواصل بنجاح! ستظهر فوراً في القائمة الجانبية (التلات شرط) 🌐✅' });
    } catch (err) {
      console.error('Error saving social links:', err);
      setSocialMsg({ type: 'error', text: `فشل الحفظ: ${err.message}` });
    } finally {
      setSavingSocial(false);
    }
  };

  if (!isGeneralAdmin) return null;

  const yearOptions = info.academicYear && !ACADEMIC_YEARS.includes(info.academicYear)
    ? [info.academicYear, ...ACADEMIC_YEARS]
    : ACADEMIC_YEARS;

  const inputClass =
    'w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl p-2.5 outline-none focus:border-blue-500 text-sm font-bold transition-colors';
  const labelClass = 'block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5';

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
        <Loader2 size={22} className="animate-spin text-blue-500" />
        <span className="text-sm font-bold">جاري تحميل الإعدادات...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-3 duration-300" dir="rtl">

      {/* ── 1. الهوية العامة للمنصة ── */}
      <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm space-y-6">

        {/* Header */}
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <Building2 className="text-blue-500" size={22} />
          <h2 className="text-lg font-black text-slate-900 dark:text-white">الهوية العامة للمنصة 🏛️</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 font-bold leading-relaxed -mt-3">
          معلومات الكنيسة ومدرسة الأحد التي تظهر في التقارير والواجهات المختلفة.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

          {/* Church Name */}
          <div>
            <label className={labelClass}>
              <span className="flex items-center gap-1"><Building2 size={12} /> اسم الكنيسة</span>
            </label>
            <input
              type="text"
              placeholder="مثال: كنيسة مارجرجس بالمعادي"
              value={info.churchName}
              onChange={e => setInfo(prev => ({ ...prev, churchName: e.target.value }))}
              className={inputClass}
            />
          </div>

          {/* School Name */}
          <div>
            <label className={labelClass}>
              <span className="flex items-center gap-1"><BookOpen size={12} /> اسم مدرسة الأحد</span>
            </label>
            <input
              type="text"
              placeholder="مثال: مدرسة أحد كنيسة مارجرجس"
              value={info.schoolName}
              onChange={e => setInfo(prev => ({ ...prev, schoolName: e.target.value }))}
              className={inputClass}
            />
          </div>

          {/* Academic Year */}
          <div>
            <label className={labelClass}>
              <span className="flex items-center gap-1"><Hash size={12} /> السنة الدراسية الحالية</span>
            </label>
            <select
              value={info.academicYear}
              onChange={e => setInfo(prev => ({ ...prev, academicYear: e.target.value }))}
              className={inputClass}
            >
              {yearOptions.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          {/* Logo Upload */}
          <div>
            <label className={labelClass}>
              <span className="flex items-center gap-1"><Image size={12} /> شعار / لوجو الكنيسة</span>
            </label>

            {/* Hidden file input */}
            <input
              type="file"
              ref={logoFileRef}
              onChange={e => handleLogoUpload(e.target.files[0])}
              accept="image/*"
              className="hidden"
            />

            <div className="flex items-center gap-2">
              {/* Upload button */}
              <button
                type="button"
                onClick={() => logoFileRef.current?.click()}
                disabled={logoUploading}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-500/10 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-500/30 hover:border-transparent font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                {logoUploading ? (
                  <><Loader2 size={14} className="animate-spin" /><span>جاري الرفع...</span></>
                ) : (
                  <><RefreshCw size={14} /><span>رفع شعار جديد</span></>
                )}
              </button>

              {/* Preview toggle button */}
              {(logoPreview || info.logoUrl) && (
                <button
                  type="button"
                  onClick={() => setShowLogoPreview(v => !v)}
                  className="flex items-center gap-1.5 py-2.5 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer"
                  title="معاينة الشعار"
                >
                  <Eye size={14} />
                </button>
              )}
            </div>

            {/* Logo URL manual input */}
            <input
              type="url"
              placeholder="أو الصق رابط الشعار مباشرةً..."
              value={info.logoUrl}
              onChange={e => {
                setInfo(prev => ({ ...prev, logoUrl: e.target.value }));
                setLogoPreview(e.target.value);
              }}
              className={`${inputClass} mt-2 text-xs`}
              dir="ltr"
            />

            {/* Logo Preview */}
            {showLogoPreview && (logoPreview || info.logoUrl) && (
              <div className="mt-3 flex items-center gap-3 p-3 bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <img
                  src={logoPreview || info.logoUrl}
                  alt="Logo Preview"
                  className="w-16 h-16 object-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                  onError={e => { e.target.style.display = 'none'; }}
                />
                <div className="space-y-0.5">
                  <p className="text-xs font-black text-slate-700 dark:text-slate-300">معاينة الشعار</p>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 break-all">
                    {(logoPreview || info.logoUrl).substring(0, 50)}...
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Alert */}
        {infoMsg && (
          <div className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-sm font-bold transition-all ${
            infoMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              : infoMsg.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400'
              : 'bg-blue-500/10 border-blue-500/20 text-blue-600 dark:text-blue-400'
          }`}>
            <div className="mt-0.5 shrink-0">
              {infoMsg.type === 'success' && <CheckCircle size={16} />}
              {infoMsg.type === 'error' && <AlertTriangle size={16} />}
              {infoMsg.type === 'info' && <Loader2 size={16} className="animate-spin" />}
            </div>
            <span className="flex-1 leading-relaxed">{infoMsg.text}</span>
            <button
              onClick={() => setInfoMsg(null)}
              className="text-xs opacity-60 hover:opacity-100 cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              ✕
            </button>
          </div>
        )}

        {/* Save Button */}
        <div className="flex justify-end pt-1">
          <button
            onClick={handleSaveInfo}
            disabled={savingInfo || logoUploading}
            className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-sm rounded-xl shadow-md hover:shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-60 border-none"
          >
            {savingInfo ? (
              <><Loader2 size={15} className="animate-spin" /><span>جاري الحفظ...</span></>
            ) : (
              <><Save size={15} /><span>حفظ الهوية العامة ✓</span></>
            )}
          </button>
        </div>

      </div>

      {/* ── 2. صندوق لينكات التواصل للكنيسة ── */}
      <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
              <Share2 size={20} />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">لينكات التواصل 🌐</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                تظهر هذه الروابط في أسفل القائمة الجانبية (التلات شرط) لسهولة وصول الخدام والمخدومين لصفحات وأرقام الكنيسة.
              </p>
            </div>
          </div>
        </div>

        {/* Social & Maps Links Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

          {/* Facebook */}
          <div className="space-y-1.5">
            <label className={labelClass}>
              <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-black">
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
                <span>صفحة / جروب فيسبوك (Facebook)</span>
              </span>
            </label>
            <input
              type="url"
              placeholder="https://facebook.com/church.page"
              value={social.facebook}
              onChange={e => setSocial(prev => ({ ...prev, facebook: e.target.value }))}
              className={`${inputClass} text-xs`}
              dir="ltr"
            />
          </div>

          {/* YouTube */}
          <div className="space-y-1.5">
            <label className={labelClass}>
              <span className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-black">
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                </svg>
                <span>قناة يوتيوب للبث المباشر (YouTube)</span>
              </span>
            </label>
            <input
              type="url"
              placeholder="https://youtube.com/@churchchannel"
              value={social.youtube}
              onChange={e => setSocial(prev => ({ ...prev, youtube: e.target.value }))}
              className={`${inputClass} text-xs`}
              dir="ltr"
            />
          </div>

          {/* Instagram */}
          <div className="space-y-1.5">
            <label className={labelClass}>
              <span className="flex items-center gap-1.5 text-pink-600 dark:text-pink-400 font-black">
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
                <span>حساب إنستجرام (Instagram)</span>
              </span>
            </label>
            <input
              type="url"
              placeholder="https://instagram.com/churchpage"
              value={social.instagram}
              onChange={e => setSocial(prev => ({ ...prev, instagram: e.target.value }))}
              className={`${inputClass} text-xs`}
              dir="ltr"
            />
          </div>

          {/* Website */}
          <div className="space-y-1.5">
            <label className={labelClass}>
              <span className="flex items-center gap-1.5 text-teal-600 dark:text-teal-400 font-black">
                <Globe size={15} />
                <span>الموقع الإلكتروني الرسمي (Website)</span>
              </span>
            </label>
            <input
              type="url"
              placeholder="https://www.church-website.com"
              value={social.website}
              onChange={e => setSocial(prev => ({ ...prev, website: e.target.value }))}
              className={`${inputClass} text-xs`}
              dir="ltr"
            />
          </div>

          {/* Location / Google Maps */}
          <div className="space-y-1.5 md:col-span-2">
            <label className={labelClass}>
              <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-black">
                <MapPin size={15} />
                <span>رابط الموقع الجغرافي (Google Maps Location) 📍</span>
              </span>
            </label>
            <input
              type="url"
              placeholder="https://maps.app.goo.gl/... أو رابط خرائط جوجل"
              value={social.mapsUrl}
              onChange={e => setSocial(prev => ({ ...prev, mapsUrl: e.target.value }))}
              className={`${inputClass} text-xs`}
              dir="ltr"
            />
          </div>

        </div>

        {/* ── قسم أرقام وروابط الواتساب المتعددة (WhatsApp Groups, Channels & Numbers) ── */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <MessageCircle size={16} className="text-emerald-500" />
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-200">روابط وأرقام الواتساب (جروبات، قنوات، أرقام) 💬</h3>
            </div>
            <button
              type="button"
              onClick={handleAddWhatsApp}
              className="flex items-center gap-1.5 py-1.5 px-3 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-600 hover:text-white border border-emerald-500/20 hover:border-transparent font-black text-xs rounded-xl transition-all cursor-pointer"
            >
              <Plus size={14} />
              <span>إضافة رابط / رقم واتساب جديد</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
            يمكنك إضافة عدة روابط لواتساب (جروب مرحلة، قناة الكنيسة، رقم واتساب مباشر..)، وعند الضغط على أيقونة الواتساب في القائمة يختار المستخدم الرابط المراد فتحه.
          </p>

          {social.whatsappLinks.length === 0 ? (
            <div className="text-center py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30 text-xs font-bold text-slate-400">
              لم تتم إضافة أي روابط واتساب حتى الآن. اضغط على "إضافة رابط / رقم واتساب جديد" لإضافة قنوات وجروبات الكنيسة.
            </div>
          ) : (
            <div className="space-y-2.5">
              {social.whatsappLinks.map((item, index) => (
                <div 
                  key={item.id || index}
                  className="flex flex-col sm:flex-row items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800"
                >
                  {/* WhatsApp Description */}
                  <div className="w-full sm:w-1/3">
                    <input
                      type="text"
                      placeholder="وصف الرابط (مثال: قناة الكنيسة الرسمية)"
                      value={item.title}
                      onChange={e => handleUpdateWhatsApp(item.id, 'title', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  {/* WhatsApp Link/Number */}
                  <div className="w-full sm:flex-1">
                    <input
                      type="text"
                      placeholder="رابط الجروب / القناة أو رقم الهاتف (مثال: https://chat.whatsapp.com/... أو 01234567890)"
                      value={item.url}
                      onChange={e => handleUpdateWhatsApp(item.id, 'url', e.target.value)}
                      className={inputClass}
                      dir="ltr"
                    />
                  </div>

                  {/* Delete WhatsApp Button */}
                  <button
                    type="button"
                    onClick={() => handleRemoveWhatsApp(item.id)}
                    className="p-2.5 bg-rose-500/10 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-500/20 hover:border-transparent rounded-xl transition-all cursor-pointer shrink-0 self-end sm:self-center"
                    title="حذف الرابط"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── قسم أرقام الهواتف المتعددة (Phone Numbers with Descriptions) ── */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Phone size={15} className="text-emerald-500" />
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-200">أرقام هواتف الاتصال (مع الوصف) 📞</h3>
            </div>
            <button
              type="button"
              onClick={handleAddPhone}
              className="flex items-center gap-1.5 py-1.5 px-3 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-600 hover:text-white border border-emerald-500/20 hover:border-transparent font-black text-xs rounded-xl transition-all cursor-pointer"
            >
              <Plus size={14} />
              <span>إضافة رقم هاتف جديد</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
            يمكنك إضافة عدة أرقام (سكرتارية، أمين الخدمة، طوارئ..)، وعند الضغط على زر الهاتف في القائمة يختار المستخدم الرقم المراد الاتصال به.
          </p>

          {social.phoneNumbers.length === 0 ? (
            <div className="text-center py-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30 text-xs font-bold text-slate-400">
              لم تتم إضافة أي أرقام هواتف حتى الآن. اضغط على "إضافة رقم هاتف جديد" لإضافة أرقام الكنيسة.
            </div>
          ) : (
            <div className="space-y-2.5">
              {social.phoneNumbers.map((phoneItem, index) => (
                <div 
                  key={phoneItem.id || index}
                  className="flex flex-col sm:flex-row items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#0f172a]/60 border border-slate-200 dark:border-slate-800"
                >
                  {/* Phone Description */}
                  <div className="w-full sm:w-1/3">
                    <input
                      type="text"
                      placeholder="وصف الرقم (مثال: سكرتارية الكنيسة)"
                      value={phoneItem.title}
                      onChange={e => handleUpdatePhone(phoneItem.id, 'title', e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  {/* Phone Number */}
                  <div className="w-full sm:flex-1">
                    <input
                      type="tel"
                      placeholder="رقم الهاتف (مثال: 01234567890)"
                      value={phoneItem.number}
                      onChange={e => handleUpdatePhone(phoneItem.id, 'number', e.target.value)}
                      className={inputClass}
                      dir="ltr"
                    />
                  </div>

                  {/* Delete Phone Button */}
                  <button
                    type="button"
                    onClick={() => handleRemovePhone(phoneItem.id)}
                    className="p-2.5 bg-rose-500/10 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-500/20 hover:border-transparent rounded-xl transition-all cursor-pointer shrink-0 self-end sm:self-center"
                    title="حذف الرقم"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Alert */}
        {socialMsg && (
          <div className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-sm font-bold transition-all ${
            socialMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              : socialMsg.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400'
              : 'bg-blue-500/10 border-blue-500/20 text-blue-600 dark:text-blue-400'
          }`}>
            <div className="mt-0.5 shrink-0">
              {socialMsg.type === 'success' && <CheckCircle size={16} />}
              {socialMsg.type === 'error' && <AlertTriangle size={16} />}
              {socialMsg.type === 'info' && <Loader2 size={16} className="animate-spin" />}
            </div>
            <span className="flex-1 leading-relaxed">{socialMsg.text}</span>
            <button
              onClick={() => setSocialMsg(null)}
              className="text-xs opacity-60 hover:opacity-100 cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              ✕
            </button>
          </div>
        )}

        {/* Save Button */}
        <div className="flex justify-end pt-1">
          <button
            onClick={handleSaveSocial}
            disabled={savingSocial}
            className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-sm rounded-xl shadow-md hover:shadow-indigo-600/20 transition-all cursor-pointer disabled:opacity-60 border-none"
          >
            {savingSocial ? (
              <><Loader2 size={15} className="animate-spin" /><span>جاري الحفظ...</span></>
            ) : (
              <><Save size={15} /><span>حفظ لينكات التواصل ✓</span></>
            )}
          </button>
        </div>

      </div>

    </div>
  );
}

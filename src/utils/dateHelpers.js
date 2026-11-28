/**
 * dateHelpers.js
 * ─────────────────────────────────────────────────────────────────────────────
 * دوال مساعدة لحساب التواريخ الخاصة بنظام توثيق نشاط الخدمة ("أنا رايح فين؟")
 */

/**
 * حساب تاريخ آخر جمعة بدقة بصيغة YYYY-MM-DD دون النظر لليوم الحالي من الأسبوع.
 * - السبت (6) -> جمعة أمس (diff = 1)
 * - الأحد (0) -> الجمعة قبل يومين (diff = 2)
 * - الإثنين (1) -> الجمعة قبل 3 أيام (diff = 3)
 * - الثلاثاء (2) -> الجمعة قبل 4 أيام (diff = 4)
 * - الأربعاء (3) -> الجمعة قبل 5 أيام (diff = 5)
 * - الخميس (4) -> الجمعة قبل 6 أيام (diff = 6)
 * - الجمعة (5) -> تاريخ جمعة اليوم (diff = 0)
 *
 * @param {Date|string|number} [baseDate=new Date()]
 * @returns {string} التاريخ بصيغة YYYY-MM-DD
 */
export function getLastFridayDate(baseDate = new Date()) {
  const d = new Date(baseDate);
  const day = d.getDay(); // 0: Sunday, 1: Monday, ..., 5: Friday, 6: Saturday

  // حساب عدد الأيام المنقضية للوصول لآخر جمعة
  const diff = (day >= 5) ? (day - 5) : (day + 2);
  d.setDate(d.getDate() - diff);

  // إرجاع التاريخ بصيغة YYYY-MM-DD
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const date = String(d.getDate()).padStart(2, '0');

  return `${year}-${month}-${date}`;
}

/**
 * فحص ما إذا كان التوقيت الحالي يقع ضمن نافذة التفعيل الإجباري:
 * يُمكّن النظام النافذة تلقائياً بدءاً من دقيقة 12:00 صباح السبت (منتصف ليل الجمعة)
 * وحتى نهاية يوم الخميس.
 * أما خلال يوم الجمعة نفسه (day === 5)، فالخدمة تكون جارية حياً، فلا يتم قفل الشاشة.
 *
 * @param {Date|string|number} [baseDate=new Date()]
 * @returns {boolean}
 */
export function isActivityCheckWindowOpen(baseDate = new Date()) {
  const d = new Date(baseDate);
  const day = d.getDay();
  // Saturday (6), Sunday (0), Monday (1), Tuesday (2), Wednesday (3), Thursday (4)
  return day !== 5;
}

/**
 * تنسيق تاريخ الجمعة بالعربية بوضوح لعرضه في رأس النافذة المنبثقة:
 * مثال: "الجمعة 16 أكتوبر 2026"
 *
 * @param {string} dateStr صيغة YYYY-MM-DD
 * @returns {string}
 */
export function formatFridayDateArabic(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;

  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return dateStr;

  const arabicMonths = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  const monthName = arabicMonths[month - 1] || '';
  return `الجمعة ${day} ${monthName} ${year}`;
}

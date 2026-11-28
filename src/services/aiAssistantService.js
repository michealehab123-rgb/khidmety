import { auth } from '../firebase';
import { exportToExcelGeneric } from '../utils/excelExport.js';
import { matchArabicText, calculateNameMatchScore } from '../utils/arabicSearch.js';

export const GEMINI_MODEL = 'gemini-2.5-flash-lite';

async function callServerAiAssistant({ contents, systemInstruction, temperature = 0.2, maxOutputTokens = 2500, servant = null }) {
  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://server-ochre-one-17.vercel.app';
  let idToken = '';
  try {
    if (auth?.currentUser) {
      idToken = await auth.currentUser.getIdToken();
    }
  } catch {
    // Fallback to servantId auth header/body for code-based sessions
  }

  const servantId = String(servant?.id || servant?.code || servant?.servantCode || '').trim();
  const res = await fetch(`${backendUrl}/api/ai-assistant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      ...(servantId ? { 'x-servant-id': servantId } : {})
    },
    body: JSON.stringify({
      servantId,
      contents,
      systemInstruction,
      temperature,
      maxOutputTokens
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    const errMsg = data?.error || `فشل الاتصال بخادم الذكاء الاصطناعي (كود: ${res.status})`;
    throw new Error(errMsg);
  }

  return data.text || 'عذراً، لم أتمكن من استخراج إجابة.';
}

/**
 * Default verified and authorized Coptic Orthodox reference materials & books.
 */
export const DEFAULT_COPTIC_SOURCES = [
  {
    id: 'coptic_rites_fasts',
    title: 'طقس أصوام وأعياد الكنيسة القبطية الأرثوذكسية',
    author: 'لجنة الطقوس بالمجمع المقدس ومطرانية المعادي (الأنبا دانيال / المتنيح الأنبا غريغوريوس)',
    category: 'طقوس كنسية وألحان',
    type: 'book_text',
    url: 'https://copticorthodox.church',
    content: `طقوس الأصوام والأعياد في الكنيسة القبطية الأرثوذكسية:
- الصوم الكبير: 55 يوماً (أسبوع الاستعداد، الأربعين المقدسة، أسبوع الآلام). طقسه صيامي نسكي بألحان حزاوينية ومطانيات وتناول متأخر بعد الظهر. يُمنع فيه أكل السمك إطلاقاً.
- صوم الرسل: يبتدئ في اليوم التالي لعيد العنصرة وينتهي يوم 5 أبيب (عيد استشهاد القديسين بطرس وبولس). مدته متغيرة بحسب موعد عيد القيامة. صوم من الدرجة الثانية ويُسمح فيه بأكل السمك ما عدا يومي الأربعاء والجمعة.
- صوم السيدة العذراء: 15 يوماً (من 1 مسرى إلى 16 مسرى عيد صعود جسد العذراء). صوم محبوب نسكياً، يُسمح فيه بالسمك (ما عدا من ينذر صيامه بالزيت).
- صوم الميلاد المجيد: 43 يوماً (من 16 هاتور إلى 28 كيهك، و29 كيهك يوم العيد). 40 يوماً صامها موسى النبي لاستلام لوحي الشريعة + 3 أيام تذكار معجزة نقل جبل المقطم في عهد البابا أبرآم بن زرعة السرياني. يُسمح فيه بأكل السمك ما عدا الأربعاء والجمعة حتى بداية أسبوع البرامون.
- صوم يونان (نينوى): 3 أيام تسبق الصوم الكبير بأسبوعين. طقسه نسكي تماماً بدون سمك مثل الصوم الكبير، وفطره يوافق الخميس (فصح يونان).
- أسبوع الآلام: يبدأ من ختام الصوم الكبير وجمعة ختام الصوم، ثم سبت لعازر، وأحد الشعانين، والبصخة المقدسة (أقدس أوقات السنة، طقس حزايني كنسي بالكامل، لا قداسات تقام إلا في خميس العهد وسبت النور).`
  },
  {
    id: 'coptic_curriculum_sunday_school',
    title: 'سلسلة مناهج التربية الكنسية ومدارس الأحد القبطية',
    author: 'أسقفية الشباب واللجنة المجمعية للتربية الكنسية (نيافة الأنبا موسى)',
    category: 'مناهج مدارس الأحد',
    type: 'book_text',
    url: 'https://youthbishopric.com',
    content: `مناهج مدارس الأحد والتربية الكنسية الأرثوذكسية:
- المحاور الأربعة لمنهج مدارس الأحد: 1. الكتاب المقدس (دراسة العهدين القديم والجديد والشخصيات الكتابية) 2. العقيدة واللاهوت الأرثوذكسي القويم 3. الطقس والليتورجيا وتاريخ الكنيسة والشهداء 4. السلوك والحياة المسيحية وتطبيق الوصية وفضائل المحبة والخدمة.
- أسرار الكنيسة السبعة: المعمودية (باب الأسرار والولادة الجديدة)، الميرون (سكنى الروح القدس)، التوبة والاعتراف، التناول (الأفخارستيا - سر الأسرار)، مسحة المرضى (صلاة القنديل)، الزيجة (سر الإكليل المقدس)، الكهنوت. أسرار لا تُعاد: المعمودية والميرون والكهنوت.
- الأعياد السيدية الكبرى (7 أعياد): البشارة، الميلاد، الغطاس، أحد الشعانين، القيامة المجيدة، الصعود، العنصرة (حلول الروح القدس).
- الأعياد السيدية الصغرى (7 أعياد): الختان، دخول السيد المسيح الهيكل، دخوله أرض مصر، عرس قانا الجليل، التجلي، خميس العهد، أحد توما.`
  },
  {
    id: 'coptic_readings_katameros_synaxarium',
    title: 'القطمارس والسنكسار وتاريخ الكنيسة القبطية الأرثوذكسية',
    author: 'السنكسار القبطي المعتمد وقطمارس الكنيسة القبطية الأرثوذكسية',
    category: 'قراءات وسنكسار',
    type: 'book_text',
    url: 'https://st-takla.org/Feast-Sunday-Pentecost/Synaxarium.html',
    content: `قراءات الكنيسة القبطية والتقويم القبطي:
- القطمارس (كتاب القراءات الكنسية): قطمارس الآحاد، قطمارس الأيام، قطمارس الصوم الكبير، قطمارس البصخة المقدسة، قطمارس الخماسين المقدسة.
- الترتيب الليتورجي لقراءات القداس الإلهي: 1. البولس (فصل من رسائل بولس الرسول الـ 14) 2. الكاثوليكون (فصل من الرسائل الجامعة: يعقوب، بطرس، يوحنا، يهوذا) 3. الإبركسيس (فصل من سفر أعمال الرسل) 4. السنكسار (سير الآباء والشهداء وقديسي اليوم ما عدا أيام الخماسين المقدسة) 5. مزمور القداس وإنجيل القداس.
- الشهور القبطية الـ 13: توت، بابه، هاتور، كيهك، طوبة، أمشير، برمهات، برمودة، بشنس، بؤونة، أبيب، مسرى، وشهر النسيء (الشهر الصغير: 5 أو 6 أيام).`
  },
  {
    id: 'coptic_theology_pope_shenouda',
    title: 'سلسلة كتب اللاهوت المقارن وحياة الفضيلة والخدمة',
    author: 'قداسة البابا المعظم الأنبا شنودة الثالث (بابا الإسكندرية وبطريرك الكرازة المرقسية الـ 117)',
    category: 'عقيدة ولاهوت',
    type: 'book_text',
    url: 'https://copticorthodox.church',
    content: `العقيدة القبطية الأرثوذكسية بحسب تعليم البابا شنودة الثالث وكتاب اللاهوت المقارن:
- الإيمان بالثالوث الأقدس: إله واحد، آب وابن وروح قدس، جوهر واحد (أوسيا) متساوون في المجد والقدرة والأزلية.
- طبيعة السيد المسيح (الكريستولوجيا): طبيعة واحدة متجسدة لله الكلمة (ميافيزيس)، اتحاد كامل بين اللاهوت والناسوت بغير اختلاط ولا امتزاج ولا تغيير ولا انفصال ("لاهوته لم يفارق ناسوته لحظة واحدة ولا طرفة عين").
- الخلاص في المفهوم الأرثوذكسي: الإيمان الحي العامل بالمحبة + المعمودية + التوبة والاعتراف والتناول + الجهاد الروحي وحفظ الوصايا ("تمموا خلاصكم بخوف ورعدة"). لا خلاص بدون إيمان سليم وأسرار وأعمال مقدسة.`
  },
  {
    id: 'coptic_official_portal',
    title: 'الموقع الرسمي لبطريركية الأقباط الأرثوذكس والمجمع المقدس',
    author: 'المقر البابوي وبطريركية الأقباط الأرثوذكس بالقاهرة والإسكندرية',
    category: 'روابط رسمية ومواقع',
    type: 'church_link',
    url: 'https://copticorthodox.church',
    content: 'الموقع الرسمي لبطريركية الأقباط الأرثوذكس، ويشمل بيانات وقرارات المجمع المقدس برئاسة قداسة البابا تواضروس الثاني، والمناهج المعتمدة للتعليم الكنسي والمناسبات والبيانات الرسمية.'
  }
];

/**
 * Sanitizes Egyptian phone numbers:
 * - Converts Arabic digits (٠١٢٣٤٥٦٧٨٩) to standard ASCII
 * - Removes country codes (+20, 0020, 20)
 * - Automatically adds missing leading zero for 10-digit mobile numbers (e.g. 1280758598 -> 01280758598)
 * - Cleans spaces, dashes, and extra characters
 */
export function sanitizePhoneNumber(raw) {
  if (!raw) return '';
  let str = String(raw).trim();
  str = str.replace(/[٠١٢٣٤٥٦٧٨٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  let digits = str.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('0020') && digits.length === 14) {
    digits = digits.substring(4);
  } else if (digits.startsWith('020') && digits.length === 13) {
    digits = digits.substring(3);
  } else if (digits.startsWith('20') && digits.length === 12) {
    digits = digits.substring(2);
  }

  if (digits.length === 10 && (digits.startsWith('10') || digits.startsWith('11') || digits.startsWith('12') || digits.startsWith('15'))) {
    digits = '0' + digits;
  }

  return digits;
}

/**
 * Extracts and formats student personal phone(s).
 */
export function extractStudentPhone(student) {
  let p = sanitizePhoneNumber(student.phone);
  if (!p && Array.isArray(student.phones) && student.phones.length > 0) {
    const candidate = sanitizePhoneNumber(student.phones[0]);
    const parentPhonesStr = extractParentPhones(student);
    if (!parentPhonesStr.includes(candidate)) {
      p = candidate;
    }
  }
  return p || 'لا يوجد هاتف شخصي مسجل';
}

/**
 * Extracts and formats parent phone(s) with relation context (father, mother, etc.).
 */
export function extractParentPhones(student) {
  const list = [];
  if (Array.isArray(student.parentsContacts)) {
    student.parentsContacts.forEach(c => {
      const sanitized = sanitizePhoneNumber(c?.phone);
      if (sanitized) {
        const rel = c.relation === 'father' ? 'الأب' : c.relation === 'mother' ? 'الأم' : (c.relation || 'ولي أمر');
        const namePart = c.name ? ` (${c.name})` : '';
        list.push(`${rel}: ${sanitized}${namePart}`);
      }
    });
  }

  if (student.fatherPhone) {
    const sanitized = sanitizePhoneNumber(student.fatherPhone);
    if (sanitized && !list.some(item => item.includes(sanitized))) {
      list.push(`الأب: ${sanitized}`);
    }
  }

  if (student.motherPhone) {
    const sanitized = sanitizePhoneNumber(student.motherPhone);
    if (sanitized && !list.some(item => item.includes(sanitized))) {
      list.push(`الأم: ${sanitized}`);
    }
  }

  if (student.parentPhone) {
    const sanitized = sanitizePhoneNumber(student.parentPhone);
    if (sanitized && !list.some(item => item.includes(sanitized))) {
      list.push(`ولي الأمر: ${sanitized}`);
    }
  }

  // Fallback to student.phones array if no specific parent phone exists
  if (list.length === 0 && Array.isArray(student.phones)) {
    student.phones.forEach((ph, i) => {
      const sanitized = sanitizePhoneNumber(ph);
      if (sanitized && sanitized !== sanitizePhoneNumber(student.phone)) {
        list.push(`هاتف مسجل (${i + 1}): ${sanitized}`);
      }
    });
  }

  return list.length > 0 ? Array.from(new Set(list)).join(' | ') : 'لا يوجد هاتف ولي أمر مسجل';
}

/**
 * Extracts all available phones cleanly formatted and classified.
 */
export function extractAllPhones(student) {
  const details = [];

  const studentP = sanitizePhoneNumber(student.phone);
  if (studentP) {
    details.push(`المخدوم: ${studentP}`);
  }

  const parentP = extractParentPhones(student);
  if (parentP && !parentP.includes('لا يوجد')) {
    details.push(parentP);
  }

  // Also check student.phones for any numbers not yet included
  if (Array.isArray(student.phones)) {
    student.phones.forEach(ph => {
      const sanitized = sanitizePhoneNumber(ph);
      if (sanitized && !details.some(d => d.includes(sanitized))) {
        details.push(`هاتف مسجل: ${sanitized}`);
      }
    });
  }

  if (details.length === 0) {
    return 'غير مسجل';
  }

  return details.join(' | ');
}

export const extractPhones = extractAllPhones;

/**
 * Builds a direct, click-to-chat WhatsApp URL (wa.me) in international Egyptian format.
 */
export function buildWhatsAppLink(phone, messageText = '') {
  if (!phone) return null;
  let clean = sanitizePhoneNumber(phone);
  if (!clean) {
    const m = String(phone).match(/(?:01|1)[0125]\d{8}/);
    if (m) {
      clean = sanitizePhoneNumber(m[0]);
    }
  }
  if (!clean) return null;

  let intlPhone = clean;
  if (clean.startsWith('0') && clean.length === 11) {
    intlPhone = '20' + clean.slice(1);
  } else if (clean.length === 10) {
    intlPhone = '20' + clean;
  }

  const encoded = messageText ? encodeURIComponent(messageText) : '';
  return `https://wa.me/${intlPhone}${encoded ? `?text=${encoded}` : ''}`;
}

/**
 * Extracts primary parent phone number for WhatsApp links.
 */
export function getParentPrimaryPhone(student) {
  if (!student) return '';
  if (Array.isArray(student.parentsContacts) && student.parentsContacts.length > 0) {
    for (const c of student.parentsContacts) {
      const p = sanitizePhoneNumber(c?.phone);
      if (p) return p;
    }
  }
  if (student.fatherPhone) {
    const p = sanitizePhoneNumber(student.fatherPhone);
    if (p) return p;
  }
  if (student.motherPhone) {
    const p = sanitizePhoneNumber(student.motherPhone);
    if (p) return p;
  }
  if (student.parentPhone) {
    const p = sanitizePhoneNumber(student.parentPhone);
    if (p) return p;
  }
  if (Array.isArray(student.phones) && student.phones.length > 0) {
    const p = sanitizePhoneNumber(student.phones[0]);
    if (p) return p;
  }
  return '';
}

/**
 * Extracts student's personal phone number for WhatsApp links.
 */
export function getStudentPrimaryPhone(student) {
  if (!student) return '';
  const personal = extractStudentPhone(student);
  if (personal && personal !== 'لا يوجد هاتف شخصي مسجل') {
    return sanitizePhoneNumber(personal);
  }
  return '';
}

/**
 * Gets direct WhatsApp link for student's parent.
 */
export function getParentWhatsAppLink(student, messageText = '') {
  const phone = getParentPrimaryPhone(student);
  return buildWhatsAppLink(phone, messageText);
}

/**
 * Gets direct WhatsApp link for student.
 */
export function getStudentWhatsAppLink(student, messageText = '') {
  const phone = getStudentPrimaryPhone(student);
  return buildWhatsAppLink(phone, messageText);
}

/**
 * Normalizes Arabic text for flexible matching (removes tashkeel, standardizes alef/ta-marbuta/yaa).
 */
function normalizeArabic(str) {
  if (!str) return '';
  return str
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Tashkeel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\s\-_/\\,]+/g, ' ');
}

/**
 * Robustly parses student birth date string into day, month, year numbers.
 * Handles messy inputs like: '2021-08-06', '0202-07-11', '2021 /6/5', '13/7/2019', '1989-08-01'.
 */
function parseStudentBirthDate(dateStr) {
  if (!dateStr) return { day: null, month: null, year: null, raw: '', valid: false };
  const raw = String(dateStr).trim();
  
  // Clean separators
  const parts = raw.split(/[-/\\.\s]+/).map(p => p.trim()).filter(Boolean);
  if (parts.length < 3) return { day: null, month: null, year: null, raw, valid: false };

  let year = null;
  let month = null;
  let day = null;

  // Case 1: First part is year (e.g. 2021-08-06 or typo 0202-07-11)
  if (parts[0].length === 4 || parts[0] === '0202') {
    year = parts[0] === '0202' ? 2020 : parseInt(parts[0], 10);
    month = parseInt(parts[1], 10);
    day = parseInt(parts[2], 10);
  } 
  // Case 2: Last part is year (e.g. 06-08-2021)
  else if (parts[2].length === 4 || parts[2] === '0202') {
    year = parts[2] === '0202' ? 2020 : parseInt(parts[2], 10);
    day = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10);
  }

  // Validate month and day
  if (month && (month < 1 || month > 12)) {
    // Maybe swapped day/month
    if (day && day >= 1 && day <= 12 && month >= 1 && month <= 31) {
      const tmp = month;
      month = day;
      day = tmp;
    }
  }

  const valid = Boolean(year && month && month >= 1 && month <= 12);
  return { day, month, year, raw, valid };
}

/**
 * Extracts and sorts all recorded service dates across students.
 */
function getRecordedAttendanceDates(students) {
  const dates = new Set();
  (students || []).forEach(s => {
    if (Array.isArray(s.attendance)) {
      s.attendance.forEach(d => {
        if (typeof d === 'string' && d.trim()) dates.add(d.trim());
      });
    } else if (s.attendance && typeof s.attendance === 'object') {
      Object.keys(s.attendance).forEach(d => {
        if (typeof d === 'string' && d.trim()) dates.add(d.trim());
      });
    }
  });
  return Array.from(dates).sort();
}

/**
 * Computes deterministic attendance and absence metrics for a student.
 */
function computeStudentAttendanceMetrics(student, recordedDates = []) {
  let attendanceArr = [];
  if (Array.isArray(student.attendance)) {
    attendanceArr = student.attendance;
  } else if (student.attendance && typeof student.attendance === 'object') {
    attendanceArr = Object.entries(student.attendance)
      .filter(([, val]) => val === true || val?.attended === true)
      .map(([dateKey]) => dateKey);
  }

  let liturgyArr = [];
  if (Array.isArray(student.liturgyAttendance)) {
    liturgyArr = student.liturgyAttendance;
  } else if (student.liturgyAttendance && typeof student.liturgyAttendance === 'object') {
    liturgyArr = Object.entries(student.liturgyAttendance)
      .filter(([, val]) => val === true || val?.attended === true)
      .map(([dateKey]) => dateKey);
  }

  const attendanceSet = new Set(attendanceArr);
  const liturgySet = new Set(liturgyArr);
  
  const totalRecordedSessions = recordedDates.length;
  const attendedCount = recordedDates.filter(d => attendanceSet.has(d)).length;
  const absentCount = Math.max(0, totalRecordedSessions - attendedCount);
  const attendanceRate = totalRecordedSessions > 0 ? Math.round((attendedCount / totalRecordedSessions) * 100) : 0;
  
  // Find last attended date
  const sortedStudentDates = attendanceArr.slice().sort();
  const lastAttendedDate = sortedStudentDates.length > 0 ? sortedStudentDates[sortedStudentDates.length - 1] : 'لم يحضر';

  // Calculate current absence streak (consecutive absences counting backwards from latest recorded service date)
  let currentAbsenceStreak = 0;
  for (let i = recordedDates.length - 1; i >= 0; i--) {
    if (!attendanceSet.has(recordedDates[i])) {
      currentAbsenceStreak++;
    } else {
      break;
    }
  }

  // Calculate current attendance streak (consecutive attendances counting backwards)
  let currentAttendanceStreak = 0;
  for (let i = recordedDates.length - 1; i >= 0; i--) {
    if (attendanceSet.has(recordedDates[i])) {
      currentAttendanceStreak++;
    } else {
      break;
    }
  }

  const latestRecordedDate = recordedDates.length > 0 ? recordedDates[recordedDates.length - 1] : null;
  const attendedLastSession = latestRecordedDate ? attendanceSet.has(latestRecordedDate) : null;

  return {
    totalRecordedSessions,
    attendedCount,
    absentCount,
    attendanceRate,
    lastAttendedDate,
    currentAbsenceStreak,
    currentAttendanceStreak,
    attendedLastSession,
    latestRecordedDate,
    liturgyCount: liturgySet.size
  };
}

/**
 * Computes deterministic visitation metrics for a student (home visits, phone visits, last visit date, days elapsed).
 */
export function computeStudentVisitationMetrics(student) {
  if (!student) {
    return {
      homeVisitsCount: 0,
      phoneVisitsCount: 0,
      totalVisitsCount: 0,
      lastHomeVisitDate: 'لم يُزار منزلياً',
      lastPhoneVisitDate: 'لم يُتصل به',
      lastAnyVisitDate: 'لم يفتقد إطلاقاً',
      daysSinceLastVisit: 9999,
      visitationStatus: 'غير مفتقد إطلاقاً'
    };
  }

  const now = new Date();
  let homeVisitsCount = 0;
  let phoneVisitsCount = 0;
  let latestHomeTimestamp = 0;
  let latestHomeDateStr = null;
  let latestPhoneTimestamp = 0;
  let latestPhoneDateStr = null;

  const parseTimestamp = (val, defaultKey = '') => {
    if (!val) {
      if (defaultKey && defaultKey.includes('-')) {
        const d = new Date(defaultKey.length === 7 ? `${defaultKey}-01` : defaultKey);
        if (!isNaN(d.getTime())) return { time: d.getTime(), str: defaultKey };
      }
      return { time: 0, str: null };
    }
    try {
      if (val.toDate && typeof val.toDate === 'function') {
        const d = val.toDate();
        return { time: d.getTime(), str: d.toISOString().split('T')[0] };
      }
      if (typeof val.seconds === 'number') {
        const d = new Date(val.seconds * 1000);
        return { time: d.getTime(), str: d.toISOString().split('T')[0] };
      }
      const d = new Date(val);
      if (!isNaN(d.getTime())) {
        return { time: d.getTime(), str: d.toISOString().split('T')[0] };
      }
    } catch {
      // fallback
    }
    return { time: 0, str: null };
  };

  if (student.homeVisitations && typeof student.homeVisitations === 'object') {
    Object.entries(student.homeVisitations).forEach(([key, rec]) => {
      if (rec && (rec.status === 'visited' || rec.status === 'late_attended')) {
        homeVisitsCount++;
        const { time, str } = parseTimestamp(rec.timestamp, key);
        if (time > latestHomeTimestamp) {
          latestHomeTimestamp = time;
          latestHomeDateStr = str || key;
        }
      }
    });
  }

  if (student.phoneVisitations && typeof student.phoneVisitations === 'object') {
    Object.entries(student.phoneVisitations).forEach(([key, rec]) => {
      if (rec && (rec.status === 'called' || rec.status === 'late_attended')) {
        phoneVisitsCount++;
        const { time, str } = parseTimestamp(rec.timestamp, key);
        if (time > latestPhoneTimestamp) {
          latestPhoneTimestamp = time;
          latestPhoneDateStr = str || key;
        }
      }
    });
  }

  const totalVisitsCount = homeVisitsCount + phoneVisitsCount;
  const latestAnyTimestamp = Math.max(latestHomeTimestamp, latestPhoneTimestamp);
  const lastAnyVisitDate = latestHomeTimestamp >= latestPhoneTimestamp ? latestHomeDateStr : latestPhoneDateStr;

  let daysSinceLastVisit = null;
  let visitationStatus = 'غير مفتقد إطلاقاً';

  if (latestAnyTimestamp > 0) {
    const diffMs = now.getTime() - latestAnyTimestamp;
    daysSinceLastVisit = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    if (daysSinceLastVisit <= 30) {
      visitationStatus = `مفتقد حديثاً (منذ ${daysSinceLastVisit} يوم)`;
    } else {
      visitationStatus = `منقطع عن الافتقاد (منذ ${daysSinceLastVisit} يوم)`;
    }
  }

  let daysSinceLastHomeVisit = null;
  if (latestHomeTimestamp > 0) {
    const diffMs = now.getTime() - latestHomeTimestamp;
    daysSinceLastHomeVisit = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  }

  let daysSinceLastPhoneVisit = null;
  if (latestPhoneTimestamp > 0) {
    const diffMs = now.getTime() - latestPhoneTimestamp;
    daysSinceLastPhoneVisit = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  }

  return {
    homeVisitsCount,
    phoneVisitsCount,
    totalVisitsCount,
    lastHomeVisitDate: latestHomeDateStr || 'لم يُزار منزلياً',
    lastPhoneVisitDate: latestPhoneDateStr || 'لم يُتصل به',
    lastAnyVisitDate: lastAnyVisitDate || 'لم يفتقد إطلاقاً',
    daysSinceLastVisit: daysSinceLastVisit !== null ? daysSinceLastVisit : 9999,
    daysSinceLastHomeVisit: daysSinceLastHomeVisit !== null ? daysSinceLastHomeVisit : 9999,
    daysSinceLastPhoneVisit: daysSinceLastPhoneVisit !== null ? daysSinceLastPhoneVisit : 9999,
    visitationStatus
  };
}

/**
 * Computes the 7 days of the week (Saturday to Friday) around a given date.
 */
export function getWeekDaysRange(baseDate, isNextWeek = false) {
  const d = new Date(baseDate);
  if (isNextWeek) d.setDate(d.getDate() + 7);
  const dayOfWeek = d.getDay(); // 0 = Sun, 6 = Sat
  const diffToSat = (dayOfWeek + 1) % 7;
  const sat = new Date(d);
  sat.setDate(d.getDate() - diffToSat);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(sat);
    cur.setDate(sat.getDate() + i);
    days.push({ day: cur.getDate(), month: cur.getMonth() + 1 });
  }
  return days;
}

/**
 * Resolves the standardized confession father for a student.
 */
export function getStudentConfessionFather(student) {
  if (!student) return 'غير مسجل';
  const val = (student.confessionFather || student.fatherOfConfession || '').trim();
  if (!val || val === '—' || val === '-' || val === 'لا يوجد' || val === 'غير محدد' || val === 'null' || val === 'undefined') {
    return 'غير مسجل';
  }
  return val;
}

/**
 * Resolves the standardized confession father for a servant.
 */
export function getServantConfessionFather(servant) {
  if (!servant) return 'غير مسجل';
  const val = (servant.confessionFather || servant.fatherOfConfession || '').trim();
  if (!val || val === '—' || val === '-' || val === 'لا يوجد' || val === 'غير محدد' || val === 'null' || val === 'undefined') {
    return 'غير مسجل';
  }
  return val;
}

/**
 * Extracts a referenced priest / father name from a prompt if present.
 */
export function extractTargetPriestName(prompt) {
  if (!prompt || typeof prompt !== 'string') return null;
  const cleanPrompt = prompt.replace(/[؟?.,!،؛:]/g, ' ');
  const norm = normalizeArabic(cleanPrompt);

  const patterns = [
    /(?:قدس\s+ابونا|ابونا\s+القمص|ابونا\s+القس|ابونا|القمص|القس|الاب)\s+([^\d\n]+)/i,
    /(?:بيعترف\s+عند|بيعترفوا\s+عند|بيعترف\s+مع|بيعترفوا\s+مع|اعترافه\s+عند|اعترافهم\s+عند|اب\s*اعترافه|اب\s*اعترافهم)\s+([^\d\n]+)/i
  ];

  for (const pat of patterns) {
    const m = norm.match(pat);
    if (m && m[1]) {
      let candidate = m[1].trim();
      const stopWords = [
        'في', 'فصل', 'مرحله', 'ابتدائي', 'اعدادي', 'ثانوي', 'حضانه', 'ملايكه',
        'اولي', 'اولى', 'تانيه', 'ثانيه', 'تالته', 'ثالثه', 'رابعه', 'خامسه', 'سادسه',
        'مين', 'عايز', 'كشف', 'كل', 'جميع', 'مخدومين', 'خدام', 'اللي', 'بيعترفوا',
        'عند', 'مع', 'من', 'علشان', 'عشان', 'يا', 'تطبيق', 'خدمتي', 'بتاع',
        'ملوش', 'معندوش', 'مش', 'مسجل', 'بدون'
      ];
      const tokens = candidate.split(/\s+/).map(t => t.trim()).filter(t => t && !stopWords.includes(t));
      if (tokens.length > 0) {
        return tokens.slice(0, 3).join(' ');
      }
    }
  }

  return null;
}

/**
 * Detects if user prompt has specific query filters (e.g., birthday month, stage, class, birth year, attendance/absence).
 * When detected, pre-filters the student list deterministically so Gemini receives only 100% accurate matches.
 */
export function preFilterStudentsByIntent(prompt, students) {
  const normPrompt = normalizeArabic(prompt);
  const recordedDates = getRecordedAttendanceDates(students);

  const today = new Date();
  const currentMonth = today.getMonth() + 1; // 1-12
  const currentDay = today.getDate();
  const nextMonth = currentMonth === 12 ? 1 : currentMonth + 1;
  const lastMonth = currentMonth === 1 ? 12 : currentMonth - 1;

  // 1. Detect Attendance & Absence Intent
  const isAbsenceQuery = normPrompt.includes('غياب') || normPrompt.includes('بيغيب') || normPrompt.includes('غائب') || normPrompt.includes('غاب') || normPrompt.includes('منقطع') || normPrompt.includes('غائبين') || normPrompt.includes('انقطاع');
  const isAttendanceQuery = normPrompt.includes('حضور') || normPrompt.includes('مواظب') || normPrompt.includes('مواظبه') || normPrompt.includes('بيحضر') || normPrompt.includes('حضر') || normPrompt.includes('حاضرين');

  // 2. Detect birthday / birth month requests
  const isBirthdayQuery = normPrompt.includes('عيد ميلاد') || 
                          normPrompt.includes('اعياد ميلاد') || 
                          normPrompt.includes('شهر ميلاد') || 
                          normPrompt.includes('مواليد شهر') ||
                          normPrompt.includes('عيد ميلاده') ||
                          normPrompt.includes('عيد ميلادهم');

  const targetMonths = new Set();
  let isTodayBirthday = false;
  let isThisWeekBirthday = false;
  let isNextWeekBirthday = false;
  
  if (isBirthdayQuery || (normPrompt.includes('شهر') && !isAbsenceQuery && !isAttendanceQuery)) {
    // Relative months
    if (normPrompt.includes('الشهر ده') || normPrompt.includes('الشهر الحالي') || normPrompt.includes('هذا الشهر')) {
      targetMonths.add(currentMonth);
    }
    if (normPrompt.includes('الشهر الجاي') || normPrompt.includes('الشهر القادم') || normPrompt.includes('الشهر المقبل')) {
      targetMonths.add(nextMonth);
    }
    if (normPrompt.includes('الشهر اللي فات') || normPrompt.includes('الشهر الماضي') || normPrompt.includes('الشهر السابق')) {
      targetMonths.add(lastMonth);
    }

    const monthNames = [
      { name: 'يناير', num: 1 }, { name: 'فبراير', num: 2 }, { name: 'مارس', num: 3 },
      { name: 'ابريل', num: 4 }, { name: 'مايو', num: 5 }, { name: 'يونيو', num: 6 },
      { name: 'يوليو', num: 7 }, { name: 'اغسطس', num: 8 }, { name: 'سبتمبر', num: 9 },
      { name: 'اكتوبر', num: 10 }, { name: 'نوفمبر', num: 11 }, { name: 'ديسمبر', num: 12 }
    ];
    monthNames.forEach(m => {
      if (normPrompt.includes(m.name)) targetMonths.add(m.num);
    });

    const numberMatches = normPrompt.match(/(?:شهر|شهري|وشهر|و)\s*(\d{1,2})/g);
    if (numberMatches) {
      numberMatches.forEach(nm => {
        const digits = nm.match(/\d{1,2}/);
        if (digits) {
          const num = parseInt(digits[0], 10);
          if (num >= 1 && num <= 12) targetMonths.add(num);
        }
      });
    }

    if (isBirthdayQuery) {
      if (normPrompt.includes('النهارده') || normPrompt.includes('اليوم') || normPrompt.includes('تاريخ اليوم')) {
        isTodayBirthday = true;
      } else if (normPrompt.includes('الاسبوع الجاي') || normPrompt.includes('الاسبوع القادم') || normPrompt.includes('الاسبوع المقبل')) {
        isNextWeekBirthday = true;
      } else if (normPrompt.includes('الاسبوع ده') || normPrompt.includes('الاسبوع الحالي') || normPrompt.includes('هذا الاسبوع')) {
        isThisWeekBirthday = true;
      }
    }
  }

  // 3. Detect stage / class filter
  let targetStage = null;
  if (normPrompt.includes('ابتدائي')) targetStage = 'ابتدائي';
  else if (normPrompt.includes('اعدادي')) targetStage = 'اعدادي';
  else if (normPrompt.includes('ثانوي')) targetStage = 'ثانوي';
  else if (normPrompt.includes('حضانه') || normPrompt.includes('ملايكه')) {
    if (!targetStage) targetStage = 'ابتدائي';
  }

  let targetClass = null;
  if (normPrompt.includes('ملايكه') || normPrompt.includes('حضانه')) {
    targetClass = 'حضانة/ملائكة';
  } else if (normPrompt.includes('اولي') || normPrompt.includes('اولى')) {
    targetClass = 'أولى';
  } else if (normPrompt.includes('تانيه') || normPrompt.includes('ثانيه')) {
    targetClass = 'ثانية';
  } else if (normPrompt.includes('تالته') || normPrompt.includes('ثالثه')) {
    targetClass = 'ثالثة';
  } else if (normPrompt.includes('رابعه')) {
    targetClass = 'رابعة';
  } else if (normPrompt.includes('خامسه')) {
    targetClass = 'خامسة';
  } else if (normPrompt.includes('ساته') || normPrompt.includes('سادسه')) {
    targetClass = 'سادسة';
  }

  // 4. Detect birth year filter (e.g. مواليد 2020 أو قبل كده / بعد كده)
  let targetYear = null;
  let yearComparison = null; // 'lte', 'gte', 'eq'
  const yearMatch = normPrompt.match(/مواليد\s*(?:سنه\s*|عام\s*)?(\d{4})/);
  if (yearMatch) {
    targetYear = parseInt(yearMatch[1], 10);
    if (normPrompt.includes('قبل') || normPrompt.includes('اصغر') || normPrompt.includes('او اقل')) {
      yearComparison = 'lte';
    } else if (normPrompt.includes('بعد') || normPrompt.includes('اكبر') || normPrompt.includes('او اكتر')) {
      yearComparison = 'gte';
    } else {
      yearComparison = 'eq';
    }
  }

  // Extract limit count if present (e.g. "اكتر 5", "اعلى 10", "اول 3", "3 مخدومين")
  let limitCount = null;
  const countMatch = normPrompt.match(/(?:اكتر|اكبر|افضل|اعلى|اول|اقل|ادنى)?\s*(\d{1,2})\s*(?:مخدوم|مخدومين|طلاب|اسماء)?/);
  if (countMatch && countMatch[1]) {
    const num = parseInt(countMatch[1], 10);
    if (num > 0 && num <= 50) {
      limitCount = num;
    }
  }

  // Check for "last friday / last session" query or "this week" (e.g. "مين حضر اخر جمعة", "مين غاب الجمعة اللي فاتت", "الجمعة دي", "الاسبوع ده")
  const isLastFridayQuery = normPrompt.includes('اخر جمعه') || 
                            normPrompt.includes('الجمعه اللي فاتت') || 
                            normPrompt.includes('اخر خدمه') || 
                            normPrompt.includes('الجمعه الماضيه') ||
                            normPrompt.includes('الجمعه دي') ||
                            ((normPrompt.includes('الاسبوع ده') || normPrompt.includes('هذا الاسبوع')) && (isAttendanceQuery || isAbsenceQuery));

  // Check for month-specific attendance query (e.g. "مين غاب الشهر اللي فات", "مين حضر الشهر ده", "مين غاب في شهر 8")
  let targetAttendanceMonth = null;
  let attendanceMonthLabel = '';
  if ((isAbsenceQuery || isAttendanceQuery) && !isLastFridayQuery) {
    if (normPrompt.includes('الشهر اللي فات') || normPrompt.includes('الشهر الماضي') || normPrompt.includes('الشهر السابق')) {
      targetAttendanceMonth = lastMonth;
      attendanceMonthLabel = 'الشهر الماضي';
    } else if (normPrompt.includes('الشهر ده') || normPrompt.includes('الشهر الحالي') || normPrompt.includes('هذا الشهر')) {
      targetAttendanceMonth = currentMonth;
      attendanceMonthLabel = 'الشهر الحالي';
    } else {
      const monthNames = [
        { name: 'يناير', num: 1 }, { name: 'فبراير', num: 2 }, { name: 'مارس', num: 3 },
        { name: 'ابريل', num: 4 }, { name: 'مايو', num: 5 }, { name: 'يونيو', num: 6 },
        { name: 'يوليو', num: 7 }, { name: 'اغسطس', num: 8 }, { name: 'سبتمبر', num: 9 },
        { name: 'اكتوبر', num: 10 }, { name: 'نوفمبر', num: 11 }, { name: 'ديسمبر', num: 12 }
      ];
      for (const m of monthNames) {
        if (normPrompt.includes(m.name)) {
          targetAttendanceMonth = m.num;
          attendanceMonthLabel = `شهر ${m.name}`;
          break;
        }
      }
      if (!targetAttendanceMonth) {
        const numMatch = normPrompt.match(/شهر\s*(\d{1,2})/);
        if (numMatch && numMatch[1]) {
          const n = parseInt(numMatch[1], 10);
          if (n >= 1 && n <= 12) {
            targetAttendanceMonth = n;
            attendanceMonthLabel = `شهر ${n}`;
          }
        }
      }
    }
  }

  // 5. Detect Points & Rewards Intent (e.g. "مين اعلى 3 في النقاط", "اقل طلاب في الدرجات")
  const isPointsQuery = normPrompt.includes('نقط') || 
                        normPrompt.includes('نقاط') || 
                        normPrompt.includes('درجات') || 
                        normPrompt.includes('درجه') || 
                        normPrompt.includes('نقطه') ||
                        normPrompt.includes('تكريم') ||
                        normPrompt.includes('متميزين') ||
                        normPrompt.includes('شطار');

  const isLowPoints = isPointsQuery && (normPrompt.includes('اقل') || normPrompt.includes('ادنى') || normPrompt.includes('ضعيف') || normPrompt.includes('قليل'));

  // 6. Detect Phone Query Intent (Student personal phone vs Parent phone vs All phones)
  const isParentPhoneQuery = normPrompt.includes('ولي امر') || 
                             normPrompt.includes('ولى امر') || 
                             normPrompt.includes('والد') || 
                             normPrompt.includes('والده') || 
                             normPrompt.includes('والدته') || 
                             normPrompt.includes('ابوه') || 
                             normPrompt.includes('باباه') || 
                             normPrompt.includes('بابا') || 
                             normPrompt.includes('مامته') || 
                             normPrompt.includes('مامة') || 
                             normPrompt.includes('مامت') || 
                             normPrompt.includes('ماما') || 
                             normPrompt.includes('اهله') || 
                             normPrompt.includes('اهل') || 
                             normPrompt.includes('الاب') || 
                             normPrompt.includes('الام');

  const isStudentPhoneQuery = normPrompt.includes('شخصي') || 
                              normPrompt.includes('نفسه') || 
                              normPrompt.includes('رقم المخدوم') || 
                              normPrompt.includes('تليفون المخدوم') || 
                              normPrompt.includes('هاتف المخدوم') || 
                              normPrompt.includes('موبايل المخدوم') || 
                              normPrompt.includes('رقم الطالب') || 
                              normPrompt.includes('تليفون الطالب') || 
                              normPrompt.includes('هاتف الطالب') || 
                              normPrompt.includes('رقم الولد') || 
                              normPrompt.includes('رقم البنت') ||
                              normPrompt.includes('هاتفه');

  const isGeneralPhoneQuery = normPrompt.includes('تليفون') || 
                              normPrompt.includes('تلفون') || 
                              normPrompt.includes('موبايل') || 
                              normPrompt.includes('هاتف') || 
                              normPrompt.includes('ارقام') || 
                              normPrompt.includes('نمر') || 
                              normPrompt.includes('نمره') || 
                              normPrompt.includes('اتصال') || 
                              normPrompt.includes('تواصل') ||
                              normPrompt.includes('رقم');

  let phoneIntent = null;
  if (isParentPhoneQuery && !isStudentPhoneQuery) {
    phoneIntent = 'parent';
  } else if (isStudentPhoneQuery && !isParentPhoneQuery) {
    phoneIntent = 'student';
  } else if (isGeneralPhoneQuery) {
    phoneIntent = 'all';
  }

  // 7. Detect Specific Student Name Search (e.g. "عايز بيانات كرلس ميخائيل", "هاتلي تليفون مينا جورج")

  // 7. Detect Student Visitation Intent (e.g. "مين ما حدش زاره؟", "مين بدون افتقاد؟", "مين منقطعين عن الافتقاد؟", "اكتر طلاب اتعملهم افتقاد")
  const isStudentVisitationQuery = normPrompt.includes('افتقاد') || 
                                  normPrompt.includes('زياره') || 
                                  normPrompt.includes('زيارات') || 
                                  normPrompt.includes('زاره') || 
                                  normPrompt.includes('زارهم') || 
                                  normPrompt.includes('اتزار') ||
                                  normPrompt.includes('مكالمات') ||
                                  normPrompt.includes('كلمه') || 
                                  normPrompt.includes('كلمهم');

  const isNeglectedVisitation = isStudentVisitationQuery && (
    normPrompt.includes('ما حدش') || 
    normPrompt.includes('محدش') || 
    normPrompt.includes('بدون') || 
    normPrompt.includes('لم يفتقد') || 
    normPrompt.includes('ما اتزار') || 
    normPrompt.includes('ما اتعملوش') || 
    normPrompt.includes('ما اتعملش') || 
    normPrompt.includes('ما اتصل') || 
    normPrompt.includes('منقطع') || 
    normPrompt.includes('منقطعين') || 
    normPrompt.includes('مهمل')
  );

  const isHomeVisitSpecific = normPrompt.includes('منزلي') || normPrompt.includes('منزليه') || normPrompt.includes('بيت') || normPrompt.includes('بيته') || normPrompt.includes('بيوت');
  const isPhoneVisitSpecific = normPrompt.includes('تليفوني') || normPrompt.includes('مكالمه') || normPrompt.includes('مكالمات') || normPrompt.includes('اتصال');

  // 8. Detect Confession Father Intent
  const isCopticRitualQuestion = (
    normPrompt.includes('ما هو سر الاعتراف') ||
    normPrompt.includes('ما معني سر الاعتراف') ||
    normPrompt.includes('ما معنى سر الاعتراف') ||
    normPrompt.includes('طقس سر الاعتراف') ||
    normPrompt.includes('طقس سر التوبه') ||
    normPrompt.includes('اهميه سر الاعتراف') ||
    normPrompt.includes('عقيده سر الاعتراف')
  ) && !normPrompt.includes('فصل') && !normPrompt.includes('مخدوم') && !normPrompt.includes('مين');

  const isConfessionFatherQuery = !isCopticRitualQuestion && (
    normPrompt.includes('اعتراف') || 
    normPrompt.includes('اب اعتراف') || 
    normPrompt.includes('اباء اعتراف') ||
    normPrompt.includes('ابونا') || 
    normPrompt.includes('القمص') || 
    normPrompt.includes('القس')
  );

  const isMissingConfessionFather = isConfessionFatherQuery && (
    normPrompt.includes('ملوش') || 
    normPrompt.includes('معندوش') || 
    normPrompt.includes('مش مسجل') || 
    normPrompt.includes('بدون') || 
    normPrompt.includes('ما عندوش') || 
    normPrompt.includes('ما لوش') ||
    normPrompt.includes('غير مسجل') ||
    normPrompt.includes('مش بيعترف') ||
    normPrompt.includes('ما بيعترفش') ||
    normPrompt.includes('لم يعترف')
  );

  // 9. Detect Message Generation Intent (e.g. "اكتبلي رسالة افتقاد لكيرلس", "عايز رسالة تشجيع لمينا", "صيغلي رسالة تهنئة بعيد ميلاد")
  const isMessageQuery = normPrompt.includes('رساله') || 
                         normPrompt.includes('رسالة') || 
                         normPrompt.includes('رسائل') || 
                         normPrompt.includes('واتساب') || 
                         normPrompt.includes('واتس') || 
                         normPrompt.includes('اكتبلي') || 
                         normPrompt.includes('صيغلي') || 
                         (normPrompt.includes('تهنئه') && !isBirthdayQuery) ||
                         (normPrompt.includes('تهنئة') && !isBirthdayQuery) ||
                         normPrompt.includes('شجع') ||
                         normPrompt.includes('تشجيع');

  let messageCategory = 'general';
  if (isMessageQuery) {
    if (normPrompt.includes('عيد ميلاد') || normPrompt.includes('ميلاده') || normPrompt.includes('ميلادها') || normPrompt.includes('كل سنه')) {
      messageCategory = 'birthday';
    } else if (normPrompt.includes('غياب') || normPrompt.includes('بيغيب') || normPrompt.includes('ما بيحضرش') || normPrompt.includes('منقطع')) {
      messageCategory = 'absence';
    } else if (normPrompt.includes('افتقاد') || normPrompt.includes('زياره') || normPrompt.includes('زيارة') || normPrompt.includes('اطمئنان') || normPrompt.includes('وحشتنا')) {
      messageCategory = 'visitation';
    } else if (normPrompt.includes('نقاط') || normPrompt.includes('تميز') || normPrompt.includes('شكر') || normPrompt.includes('تكريم') || normPrompt.includes('شاطر')) {
      messageCategory = 'points';
    }
  }

  // Detect potential student name search
  const filterWords = [
    'كشف', 'بيانات', 'تليفون', 'هاتف', 'موبايل', 'رقم', 'نمره', 'نمر', 'ولي', 'امر',
    'الاب', 'الام', 'والد', 'والده', 'عنوان', 'فصل', 'مرحله', 'مين', 'عايز', 'ابعتلي',
    'عيد', 'اعياد', 'ميلاد', 'شهر', 'نقاط', 'درجات', 'تكريم', 'غياب', 'حضور', 'مواظب',
    'بيغيب', 'بيحضر', 'غايب', 'حاضر', 'غيابه', 'حضوره', 'ابتدائي',
    'اعدادي', 'ثانوي', 'حضانه', 'ملايكه', 'اولى', 'ثانيه', 'ثالثه', 'رابعه', 'خامسه', 'سادسه',
    'افتقاد', 'زياره', 'زيارات', 'مكالمات',
    'اعتراف', 'ابونا', 'القمص', 'القس', 'كاهن',
    'رساله', 'رسالة', 'رسائل', 'واتساب', 'واتس', 'اكتبلي', 'صيغلي', 'تهنئه', 'تهنئة',
    'تشجيع', 'شجع', 'عشان', 'علشان', 'اطمئنان', 'وحشتنا'
  ];
  const filterWordsSet = new Set(filterWords.map(w => normalizeArabic(w)));

  let potentialNameQuery = normPrompt.split(/\s+/).filter(word => {
    const cleanWord = word.replace(/[؟?.,!،؛:]/g, '');
    if (!cleanWord) return false;
    if (filterWordsSet.has(cleanWord)) return false;
    if (cleanWord.startsWith('ل') && cleanWord.length >= 4 && filterWordsSet.has(cleanWord.slice(1))) {
      return false;
    }
    if (cleanWord.startsWith('ب') && cleanWord.length >= 4 && filterWordsSet.has(cleanWord.slice(1))) {
      return false;
    }
    return true;
  }).map(w => {
    const clean = w.replace(/[؟?.,!،؛:]/g, '');
    if (clean.startsWith('ل') && clean.length >= 4) {
      return clean.slice(1);
    }
    return clean;
  }).join(' ').trim();

  let matchedStudentByName = null;
  const allowNameSearch = isMessageQuery || (!isPointsQuery && !isAbsenceQuery && !isAttendanceQuery && !isStudentVisitationQuery && !isConfessionFatherQuery);
  if (allowNameSearch && potentialNameQuery.length >= 3) {
    // Score all students against the potential name query
    const scoredStudents = students.map(s => {
      const score = calculateNameMatchScore(potentialNameQuery, s.name);
      const isDirectMatch = matchArabicText(potentialNameQuery, s.name);
      return {
        student: s,
        score: isDirectMatch ? Math.max(score, 85) : score
      };
    }).filter(item => item.score >= 60)
      .sort((a, b) => b.score - a.score);

    if (scoredStudents.length > 0) {
      const topMatch = scoredStudents[0];
      // If we have a very strong match (>= 80) or multiple relevant matches
      matchedStudentByName = scoredStudents.filter(item => item.score >= Math.max(70, topMatch.score - 10)).map(item => item.student);
    }
  }

  // If NO specific filters, name matches, points, attendance, or visitation queries were detected, return null
  const hasSpecificFilter = targetMonths.size > 0 || 
                            isTodayBirthday ||
                            isThisWeekBirthday ||
                            isNextWeekBirthday ||
                            (targetYear && yearComparison) || 
                            (targetClass && (isBirthdayQuery || normPrompt.includes('مخدومين') || normPrompt.includes('اسماء') || isAbsenceQuery || isAttendanceQuery || isPointsQuery || isStudentVisitationQuery || isConfessionFatherQuery || isMessageQuery || Boolean(phoneIntent))) ||
                            isAbsenceQuery || 
                            isAttendanceQuery ||
                            isLastFridayQuery ||
                            Boolean(targetAttendanceMonth) ||
                            isPointsQuery ||
                            isStudentVisitationQuery ||
                            isConfessionFatherQuery ||
                            isMessageQuery ||
                            Boolean(phoneIntent && (targetClass || targetStage)) ||
                            (matchedStudentByName && matchedStudentByName.length > 0);

  if (!hasSpecificFilter) {
    return null;
  }

  // If a specific student was targeted by name, return that matched student immediately
  if (matchedStudentByName && matchedStudentByName.length > 0 && (isMessageQuery || (!isBirthdayQuery && !isAbsenceQuery && !isAttendanceQuery && !targetMonths.size && !isTodayBirthday && !isThisWeekBirthday))) {
    let studentNote = `تم العثور على المخدوم المطابق برمجياً بالاسم ومرادفاته القبطية بدقة 100% (${matchedStudentByName.map(s => s.name).join('، ')}).`;
    if (isMessageQuery) {
      studentNote += ` والمطلوب صياغة وتوليد رسالة واتساب مخصصة ومحبة (${messageCategory}) موجهة لولي الأمر وللمخدوم مع روابط الإرسال المباشرة.`;
    } else if (phoneIntent === 'parent') {
      studentNote += ' والمطلوب تحديداً هو هاتف ولي الأمر (الأب / الأم / صلة القرابة).';
    } else if (phoneIntent === 'student') {
      studentNote += ' والمطلوب تحديداً هو رقم هاتف المخدوم الشخصي فقط.';
    } else if (phoneIntent === 'all') {
      studentNote += ' والمطلوب هو جميع أرقام الهواتف والتواصل المتاحة مصنفة بدقة.';
    }

    return {
      filteredStudents: matchedStudentByName,
      targetMonths: [],
      targetStage: null,
      targetClass: null,
      targetYear: null,
      yearComparison: null,
      isAttendanceQuery: false,
      isPointsQuery: false,
      isVisitationQuery: false,
      isConfessionFatherQuery: false,
      isMessageQuery: Boolean(isMessageQuery),
      messageCategory,
      phoneIntent,
      isSpecificStudentQuery: true,
      customInstructionNote: studentNote,
      effectiveRecordedDates: recordedDates
    };
  }

  // First: filter by Stage and Class
  let scopedStudents = students.filter(student => {
    // Filter by stage
    if (targetStage) {
      const sStage = normalizeArabic(student.schoolGrade || student.assignedStage || student.grade || student.assignedClass || '');
      if (!sStage.includes(normalizeArabic(targetStage))) return false;
    }

    // Filter by class
    if (targetClass) {
      const sClass = normalizeArabic(student.assignedClass || '');
      const nTarget = normalizeArabic(targetClass);
      if (nTarget.includes('ملايكه') || nTarget.includes('حضانه')) {
        if (!sClass.includes('ملايكه') && !sClass.includes('حضانه')) return false;
      } else {
        if (!sClass.includes(nTarget)) return false;
      }
    }

    return true;
  });

  // Calculate scope-specific recorded dates (e.g., fridays recorded for this specific class)
  const scopedDates = getRecordedAttendanceDates(scopedStudents);
  let effectiveRecordedDates = scopedDates.length > 0 ? scopedDates : recordedDates;

  let customInstructionNote = '';

  // If a specific attendance month was targeted (e.g. الشهر اللي فات or شهر 8)
  if (targetAttendanceMonth) {
    const mStr = String(targetAttendanceMonth).padStart(2, '0');
    const monthFilteredDates = effectiveRecordedDates.filter(dStr => {
      const parts = dStr.split('-');
      return parts.length >= 2 && parts[1] === mStr;
    });
    if (monthFilteredDates.length > 0) {
      effectiveRecordedDates = monthFilteredDates;
      customInstructionNote += `تم حصر جمعات الخدمة لـ (${attendanceMonthLabel}) برمجياً (${effectiveRecordedDates.length} جمعة: ${effectiveRecordedDates.join('، ')}). `;
    } else {
      customInstructionNote += `تنبيه: لا توجد أي جمعات خدمة مسجلة في قاعدة البيانات لـ (${attendanceMonthLabel}). `;
    }
  }

  // Next: apply birth date/year filters if requested
  if (isTodayBirthday) {
    scopedStudents = scopedStudents.filter(student => {
      const parsedDate = parseStudentBirthDate(student.birthDate);
      return parsedDate.month === currentMonth && parsedDate.day === currentDay;
    });
    customInstructionNote += `تم تحديد المخدومين الذين يوافق عيد ميلادهم اليوم (${currentDay}/${currentMonth}) برمجياً بدقة 100% (${scopedStudents.length} مخدوم). `;
  } else if (isThisWeekBirthday || isNextWeekBirthday) {
    const weekDays = getWeekDaysRange(today, isNextWeekBirthday);
    scopedStudents = scopedStudents.filter(student => {
      const parsedDate = parseStudentBirthDate(student.birthDate);
      return weekDays.some(w => w.day === parsedDate.day && w.month === parsedDate.month);
    });
    customInstructionNote += `تم تحديد المخدومين الذين يوافق عيد ميلادهم ${isNextWeekBirthday ? 'الأسبوع القادم' : 'هذا الأسبوع'} برمجياً بدقة 100% (${scopedStudents.length} مخدوم). `;
  } else if (targetMonths.size > 0 || targetYear) {
    scopedStudents = scopedStudents.filter(student => {
      const parsedDate = parseStudentBirthDate(student.birthDate);
      if (targetMonths.size > 0) {
        if (!parsedDate.month || !targetMonths.has(parsedDate.month)) return false;
      }
      if (targetYear) {
        if (!parsedDate.year) return false;
        if (yearComparison === 'lte' && parsedDate.year > targetYear) return false;
        if (yearComparison === 'gte' && parsedDate.year < targetYear) return false;
        if (yearComparison === 'eq' && parsedDate.year !== targetYear) return false;
      }
      return true;
    });
  }

  // Next: apply attendance / absence filtering & sorting
  let filtered = scopedStudents;

  if (isLastFridayQuery) {
    const latestDate = effectiveRecordedDates[effectiveRecordedDates.length - 1];
    if (isAbsenceQuery) {
      // Who was absent on the last friday
      filtered = scopedStudents.filter(s => {
        const metrics = computeStudentAttendanceMetrics(s, effectiveRecordedDates);
        return metrics.attendedLastSession === false;
      });
      customInstructionNote = `تم فرز الغائبين في آخر جمعة خدمة (${latestDate || 'الجمعة الماضية'}) برمجياً بدقة 100% (${filtered.length} مخدوم).`;
    } else {
      // Who attended on the last friday
      filtered = scopedStudents.filter(s => {
        const metrics = computeStudentAttendanceMetrics(s, effectiveRecordedDates);
        return metrics.attendedLastSession === true;
      });
      customInstructionNote = `تم فرز الحاضرين في آخر جمعة خدمة (${latestDate || 'الجمعة الماضية'}) برمجياً بدقة 100% (${filtered.length} مخدوم).`;
    }
  } else if (isAbsenceQuery) {
    // Sort by absence count desc, then by absence streak desc
    const sorted = [...scopedStudents].sort((a, b) => {
      const mA = computeStudentAttendanceMetrics(a, effectiveRecordedDates);
      const mB = computeStudentAttendanceMetrics(b, effectiveRecordedDates);
      if (mB.absentCount !== mA.absentCount) {
        return mB.absentCount - mA.absentCount;
      }
      return mB.currentAbsenceStreak - mA.currentAbsenceStreak;
    });

    let candidates = sorted;
    if (targetAttendanceMonth) {
      candidates = sorted.filter(s => {
        const m = computeStudentAttendanceMetrics(s, effectiveRecordedDates);
        return m.absentCount > 0;
      });
    }

    const countToTake = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : candidates.length);
    filtered = candidates.slice(0, countToTake);
    customInstructionNote = (customInstructionNote ? customInstructionNote + ' ' : '') + `تم فرز وحساب المخدومين الأكثر غياباً برمجياً بدقة 100% (${filtered.length} مخدوم)، بناءً على إجمالي مرات الغياب وأسابيع الانقطاع المتتالية من إجمالي (${effectiveRecordedDates.length}) جمعة خدمة مسجلة.`;
  } else if (isAttendanceQuery && (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') || normPrompt.includes('مواظب') || limitCount || targetAttendanceMonth)) {
    // Sort by attendance count desc, then by attendance streak desc
    const sorted = [...scopedStudents].sort((a, b) => {
      const mA = computeStudentAttendanceMetrics(a, effectiveRecordedDates);
      const mB = computeStudentAttendanceMetrics(b, effectiveRecordedDates);
      if (mB.attendedCount !== mA.attendedCount) {
        return mB.attendedCount - mA.attendedCount;
      }
      return mB.currentAttendanceStreak - mA.currentAttendanceStreak;
    });

    let candidates = sorted;
    if (targetAttendanceMonth) {
      candidates = sorted.filter(s => {
        const m = computeStudentAttendanceMetrics(s, effectiveRecordedDates);
        return m.attendedCount > 0;
      });
    }

    const countToTake = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : candidates.length);
    filtered = candidates.slice(0, countToTake);
    customInstructionNote = (customInstructionNote ? customInstructionNote + ' ' : '') + `تم فرز وحساب المخدومين الأكثر مواظبة وحضوراً برمجياً بدقة 100% (${filtered.length} مخدوم)، بناءً على عدد مرات الحضور من إجمالي (${effectiveRecordedDates.length}) جمعة خدمة مسجلة.`;
  } else if (isPointsQuery) {
    // Sort deterministically by student points
    const sorted = [...scopedStudents].sort((a, b) => {
      const pA = typeof a.points === 'number' ? a.points : parseInt(a.points, 10) || 0;
      const pB = typeof b.points === 'number' ? b.points : parseInt(b.points, 10) || 0;
      return isLowPoints ? (pA - pB) : (pB - pA);
    });

    const countToTake = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') || normPrompt.includes('اقل') ? 5 : sorted.length);
    filtered = sorted.slice(0, countToTake);
    customInstructionNote = `تم فرز وحساب المخدومين ${isLowPoints ? 'الأقل' : 'الأعلى والأكثر تميزاً'} في النقاط برمجياً بدقة 100% (${filtered.length} مخدوم).`;
  } else if (isStudentVisitationQuery) {
    if (isNeglectedVisitation) {
      // Filter students who have 0 visits or haven't been visited in > 30 days
      const unvisitedOrOverdue = scopedStudents.filter(s => {
        const metrics = computeStudentVisitationMetrics(s);
        if (isHomeVisitSpecific) {
          return metrics.homeVisitsCount === 0 || (metrics.daysSinceLastHomeVisit !== null && metrics.daysSinceLastHomeVisit > 30);
        }
        if (isPhoneVisitSpecific) {
          return metrics.phoneVisitsCount === 0 || (metrics.daysSinceLastPhoneVisit !== null && metrics.daysSinceLastPhoneVisit > 30);
        }
        return metrics.totalVisitsCount === 0 || (metrics.daysSinceLastVisit !== null && metrics.daysSinceLastVisit > 30);
      }).sort((a, b) => {
        const mA = computeStudentVisitationMetrics(a);
        const mB = computeStudentVisitationMetrics(b);
        const countA = isHomeVisitSpecific ? mA.homeVisitsCount : (isPhoneVisitSpecific ? mA.phoneVisitsCount : mA.totalVisitsCount);
        const countB = isHomeVisitSpecific ? mB.homeVisitsCount : (isPhoneVisitSpecific ? mB.phoneVisitsCount : mB.totalVisitsCount);
        if (countA !== countB) return countA - countB;
        const daysA = isHomeVisitSpecific ? (mA.daysSinceLastHomeVisit ?? 9999) : (isPhoneVisitSpecific ? (mA.daysSinceLastPhoneVisit ?? 9999) : (mA.daysSinceLastVisit ?? 9999));
        const daysB = isHomeVisitSpecific ? (mB.daysSinceLastHomeVisit ?? 9999) : (isPhoneVisitSpecific ? (mB.daysSinceLastPhoneVisit ?? 9999) : (mB.daysSinceLastVisit ?? 9999));
        return daysB - daysA;
      });

      const countToTake = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 10 : unvisitedOrOverdue.length);
      filtered = unvisitedOrOverdue.slice(0, countToTake);
      customInstructionNote = `تم فرز وحصر المخدومين غير المفتقدين أو المنقطعين عن الافتقاد (${isHomeVisitSpecific ? 'المنزلي' : isPhoneVisitSpecific ? 'الهاتفي' : 'المنزلي والهاتفي'}) برمجياً بدقة 100% (${filtered.length} مخدوم).`;
    } else {
      // General visitation query or ranking
      const isLeastVisited = normPrompt.includes('اقل') || normPrompt.includes('اصغر');
      const sorted = [...scopedStudents].sort((a, b) => {
        const mA = computeStudentVisitationMetrics(a);
        const mB = computeStudentVisitationMetrics(b);
        const countA = isHomeVisitSpecific ? mA.homeVisitsCount : (isPhoneVisitSpecific ? mA.phoneVisitsCount : mA.totalVisitsCount);
        const countB = isHomeVisitSpecific ? mB.homeVisitsCount : (isPhoneVisitSpecific ? mB.phoneVisitsCount : mB.totalVisitsCount);
        return isLeastVisited ? (countA - countB) : (countB - countA);
      });

      const countToTake = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') || normPrompt.includes('اقل') ? 5 : sorted.length);
      filtered = sorted.slice(0, countToTake);
      customInstructionNote = `تم فرز وحساب افتقادات المخدومين (${isHomeVisitSpecific ? 'المنزلية' : isPhoneVisitSpecific ? 'الهاتفية' : 'المنزلية والهاتفية'}) برمجياً بدقة 100% (${filtered.length} مخدوم).`;
    }
  } else if (isConfessionFatherQuery) {
    if (isMissingConfessionFather) {
      filtered = scopedStudents.filter(s => {
        const father = getStudentConfessionFather(s);
        return father === 'غير مسجل';
      });
      const countToTake = limitCount || filtered.length;
      filtered = filtered.slice(0, countToTake);
      customInstructionNote = `تم حصر المخدومين غير المسجل لهم أب اعتراف برمجياً بدقة 100% (${filtered.length} مخدوم). يرجى التنسيق لتسجيل وتحديد أباء اعترافهم.`;
    } else {
      const targetPriest = extractTargetPriestName(prompt);
      if (targetPriest) {
        filtered = scopedStudents.filter(s => {
          const father = getStudentConfessionFather(s);
          if (father === 'غير مسجل') return false;
          return calculateNameMatchScore(father, targetPriest) >= 50 || 
                 matchArabicText(father, targetPriest) ||
                 normalizeArabic(father).includes(normalizeArabic(targetPriest));
        });
        const countToTake = limitCount || filtered.length;
        filtered = filtered.slice(0, countToTake);
        customInstructionNote = `تم فرز وحصر المخدومين التابعين لأب الاعتراف (${targetPriest}) برمجياً بدقة 100% (${filtered.length} مخدوم).`;
      } else {
        // Group / sort students by confession father
        const sorted = [...scopedStudents].sort((a, b) => {
          const fA = getStudentConfessionFather(a);
          const fB = getStudentConfessionFather(b);
          if (fA === 'غير مسجل' && fB !== 'غير مسجل') return 1;
          if (fA !== 'غير مسجل' && fB === 'غير مسجل') return -1;
          return fA.localeCompare(fB, 'ar');
        });
        const countToTake = limitCount || sorted.length;
        filtered = sorted.slice(0, countToTake);
        customInstructionNote = `تم تصنيف وترتيب كشف المخدومين بحسب أب الاعتراف برمجياً بدقة 100% (${filtered.length} مخدوم).`;
      }
    }
  }

  if (phoneIntent) {
    if (phoneIntent === 'parent') {
      customInstructionNote += (customInstructionNote ? ' | ' : '') + 'تم تحديد طلب أرقام أولياء الأمور تحديداً.';
    } else if (phoneIntent === 'student') {
      customInstructionNote += (customInstructionNote ? ' | ' : '') + 'تم تحديد طلب الهاتف الشخصي للمخدومين تحديداً.';
    } else if (phoneIntent === 'all') {
      customInstructionNote += (customInstructionNote ? ' | ' : '') + 'تم تحديد طلب جميع أرقام الهواتف والتواصل.';
    }
  }

  return {
    filteredStudents: filtered,
    targetMonths: Array.from(targetMonths),
    targetStage,
    targetClass,
    targetYear,
    yearComparison,
    isAttendanceQuery: Boolean(isAttendanceQuery || isAbsenceQuery || isLastFridayQuery),
    isPointsQuery: Boolean(isPointsQuery),
    isVisitationQuery: Boolean(isStudentVisitationQuery),
    isNeglectedVisitation: Boolean(isNeglectedVisitation),
    isHomeVisitSpecific: Boolean(isHomeVisitSpecific),
    isPhoneVisitSpecific: Boolean(isPhoneVisitSpecific),
    isConfessionFatherQuery: Boolean(isConfessionFatherQuery),
    isMissingConfessionFather: Boolean(isMissingConfessionFather),
    isMessageQuery: Boolean(isMessageQuery),
    messageCategory,
    phoneIntent,
    customInstructionNote,
    effectiveRecordedDates
  };
}

/**
 * Extracts comma-separated classes assigned to a servant.
 */
export function getServantClassesText(s) {
  if (!s) return 'غير محدد';
  const set = new Set();
  if (s.assignedClass) set.add(s.assignedClass);
  if (Array.isArray(s.myClasses)) s.myClasses.forEach(c => c && set.add(c));
  if (Array.isArray(s.managedClasses)) s.managedClasses.forEach(c => c && set.add(c));
  return Array.from(set).join('، ') || 'غير محدد';
}

/**
 * Extracts comma-separated stages assigned to a servant.
 */
export function getServantStageText(s) {
  if (!s) return 'غير محدد';
  const set = new Set();
  if (s.assignedStage) set.add(s.assignedStage);
  if (s.grade) set.add(s.grade);
  if (Array.isArray(s.assignedStages)) s.assignedStages.forEach(stg => stg && set.add(stg));
  return Array.from(set).join('، ') || 'غير محدد';
}

/**
 * Computes weekly attendance, liturgy, meeting, and student visitation metrics for a servant.
 */
export function computeServantMetrics(servant, students = []) {
  if (!servant) return null;

  const weeklyFollowUp = servant.weeklyFollowUp || {};
  const fridayKeys = Object.keys(weeklyFollowUp).sort();
  const totalRecordedWeeks = fridayKeys.length;

  let serviceAttendanceCount = 0;
  let liturgyAttendanceCount = 0;
  let meetingAttendanceCount = 0;
  let preparationCount = 0;

  fridayKeys.forEach(k => {
    const entry = weeklyFollowUp[k];
    if (entry) {
      if (entry.attendanceService) serviceAttendanceCount++;
      if (entry.attendanceLiturgy) liturgyAttendanceCount++;
      if (entry.attendanceMeeting) meetingAttendanceCount++;
      if (entry.preparation) preparationCount++;
    }
  });

  const serviceRate = totalRecordedWeeks > 0 ? Math.round((serviceAttendanceCount / totalRecordedWeeks) * 100) : 0;
  const liturgyRate = totalRecordedWeeks > 0 ? Math.round((liturgyAttendanceCount / totalRecordedWeeks) * 100) : 0;
  const meetingRate = totalRecordedWeeks > 0 ? Math.round((meetingAttendanceCount / totalRecordedWeeks) * 100) : 0;

  const latestFridayKey = fridayKeys.length > 0 ? fridayKeys[fridayKeys.length - 1] : null;
  let attendedLastService = 'غير مسجل';
  let attendedLastLiturgy = 'غير مسجل';
  let attendedLastMeeting = 'غير مسجل';

  if (latestFridayKey && weeklyFollowUp[latestFridayKey]) {
    const lastEntry = weeklyFollowUp[latestFridayKey];
    attendedLastService = lastEntry.attendanceService === true ? 'نعم' : (lastEntry.attendanceService === false ? 'لا' : 'غير مسجل');
    attendedLastLiturgy = lastEntry.attendanceLiturgy === true ? 'نعم' : (lastEntry.attendanceLiturgy === false ? 'لا' : 'غير مسجل');
    attendedLastMeeting = lastEntry.attendanceMeeting === true ? 'نعم' : (lastEntry.attendanceMeeting === false ? 'لا' : 'غير مسجل');
  }

  // Calculate visitation activity from students
  const servantIdStr = String(servant.id || '').trim();
  const servantCode = String(servant.code || servant.servantCode || servant.id || '').trim();
  const servantName = (servant.nameStr || servant.name || '').trim();
  const normServantName = normalizeArabic(servantName);
  const servantUid = String(servant.uid || '').trim();

  const isMatchServant = (record) => {
    if (!record) return false;
    const recordServantId = String(record.servantId || '').trim();
    const recordServantName = String(record.servantName || '').trim();

    if (recordServantId) {
      if (servantIdStr && recordServantId === servantIdStr) return true;
      if (servantCode && recordServantId === servantCode) return true;
      if (servantUid && recordServantId === servantUid) return true;
    }

    if (Array.isArray(record.visitedByIds) && record.visitedByIds.some(vId => {
      const sVId = String(vId || '').trim();
      return (servantIdStr && sVId === servantIdStr) || (servantCode && sVId === servantCode) || (servantUid && sVId === servantUid);
    })) {
      return true;
    }

    if (Array.isArray(record.visitedBy) && record.visitedBy.some(nameStr => {
      if (!nameStr) return false;
      const normNameStr = normalizeArabic(nameStr);
      if (normServantName && normNameStr.includes(normServantName)) return true;
      if (servantCode && nameStr.includes(servantCode)) return true;
      return false;
    })) {
      return true;
    }

    if (recordServantName) {
      const normRecordName = normalizeArabic(recordServantName);
      if (normServantName && normRecordName.includes(normServantName)) return true;
      if (servantCode && recordServantName.includes(servantCode)) return true;
    }

    return false;
  };

  let homeVisitsCount = 0;
  let phoneVisitsCount = 0;

  (students || []).forEach(st => {
    if (st.homeVisitations) {
      Object.values(st.homeVisitations).forEach(rec => {
        if (rec && (rec.status === 'visited' || rec.status === 'late_attended') && isMatchServant(rec)) {
          homeVisitsCount++;
        }
      });
    }
    if (st.phoneVisitations) {
      Object.values(st.phoneVisitations).forEach(rec => {
        if (rec && (rec.status === 'called' || rec.status === 'late_attended') && isMatchServant(rec)) {
          phoneVisitsCount++;
        }
      });
    }
  });

  const totalVisitsCount = homeVisitsCount + phoneVisitsCount;

  return {
    totalRecordedWeeks,
    serviceAttendanceCount,
    serviceRate,
    liturgyAttendanceCount,
    liturgyRate,
    meetingAttendanceCount,
    meetingRate,
    preparationCount,
    latestFridayKey,
    attendedLastService,
    attendedLastLiturgy,
    attendedLastMeeting,
    homeVisitsCount,
    phoneVisitsCount,
    totalVisitsCount
  };
}

/**
 * Pre-filters and sorts servants based on user intent (visitations, liturgy, meetings, preparation, stage, class, name).
 */
export function preFilterServantsByIntent(prompt, servants = [], students = []) {
  if (!prompt || typeof prompt !== 'string') {
    return { isServantQuery: false };
  }

  const normPrompt = normalizeArabic(prompt);

  // Servant-related query keywords
  const servantKeywords = [
    'خادم', 'خدام', 'الخدام', 'امين مرحله', 'امين مرحله', 'خادم فصل', 'امين فصل', 'امناء', 
    'اجتماع الخدام', 'تحضير الدرس', 'افتقاد الخدام'
  ];

  const hasServantKeyword = servantKeywords.some(k => normPrompt.includes(normalizeArabic(k)));

  if (!hasServantKeyword) {
    return { isServantQuery: false };
  }

  // If asking about the students of a servant rather than the servant's stats
  const isAskingAboutStudentsOfServant = (normPrompt.startsWith('مين المخدومين') || normPrompt.startsWith('مين الطلاب') || normPrompt.includes('مخدومين فصل')) &&
                                        !normPrompt.includes('كشف الخدام') && !normPrompt.includes('بيانات الخادم');
  if (isAskingAboutStudentsOfServant) {
    return { isServantQuery: false };
  }

  let filtered = [...servants];
  let customInstructionNote = '';
  let queryType = 'general';

  // 1. Stage filter
  if (normPrompt.includes('ابتدائي')) {
    filtered = filtered.filter(s => {
      const stg = normalizeArabic(getServantStageText(s));
      return stg.includes('ابتدائي');
    });
    customInstructionNote += 'تمت تصفية الخدام لمرحلة الابتدائي فقط. ';
  } else if (normPrompt.includes('اعدادي')) {
    filtered = filtered.filter(s => {
      const stg = normalizeArabic(getServantStageText(s));
      return stg.includes('اعدادي');
    });
    customInstructionNote += 'تمت تصفية الخدام لمرحلة الإعدادي فقط. ';
  } else if (normPrompt.includes('ثانوي')) {
    filtered = filtered.filter(s => {
      const stg = normalizeArabic(getServantStageText(s));
      return stg.includes('ثانوي');
    });
    customInstructionNote += 'تمت تصفية الخدام لمرحلة الثانوي فقط. ';
  }

  // 2. Class filter
  if (normPrompt.includes('حضانه') || normPrompt.includes('ملائكه')) {
    filtered = filtered.filter(s => {
      const cls = normalizeArabic(getServantClassesText(s));
      return cls.includes('حضانه') || cls.includes('ملائكه');
    });
    customInstructionNote += 'تمت تصفية الخدام لفصل حضانة/ملائكة. ';
  } else if (normPrompt.includes('اولي') || normPrompt.includes('اولى')) {
    filtered = filtered.filter(s => normalizeArabic(getServantClassesText(s)).includes('اولي') || normalizeArabic(getServantClassesText(s)).includes('اولى'));
  } else if (normPrompt.includes('تانيه') || normPrompt.includes('ثانيه')) {
    filtered = filtered.filter(s => normalizeArabic(getServantClassesText(s)).includes('تانيه') || normalizeArabic(getServantClassesText(s)).includes('ثانيه'));
  } else if (normPrompt.includes('تالته') || normPrompt.includes('ثالثه')) {
    filtered = filtered.filter(s => normalizeArabic(getServantClassesText(s)).includes('تالته') || normalizeArabic(getServantClassesText(s)).includes('ثالثه'));
  }

  // 3. Name search
  const servantNameMatch = normPrompt.match(/(?:الخادم|خادم|امين)\s+([^\d\n,.;:?!]+)/);
  if (servantNameMatch && servantNameMatch[1]) {
    const rawTargetName = servantNameMatch[1].trim();
    const skipWords = ['المرحله', 'مرحله', 'الفصل', 'فصل', 'ابتدائي', 'اعدادي', 'ثانوي', 'اكتر', 'اعلى', 'اقل', 'كل', 'جميع', 'المسيح'];
    const cleanedTargetName = rawTargetName.split(' ').filter(w => !skipWords.includes(w)).join(' ');
    
    if (cleanedTargetName && cleanedTargetName.length >= 2) {
      const nameMatched = filtered.filter(s => {
        const sName = s.name || '';
        const score = calculateNameMatchScore(sName, cleanedTargetName);
        return score >= 60 || matchArabicText(sName, cleanedTargetName);
      });
      if (nameMatched.length > 0) {
        filtered = nameMatched;
        customInstructionNote += `تم مطابقة وبحث الخادم (${cleanedTargetName}) بالاسم بدقة برمجياً. `;
      }
    }
  }

  // 4. Limit count
  let limitCount = null;
  const countMatch = normPrompt.match(/(?:اكتر|اكبر|افضل|اعلى|اول|اقل|ادنى)?\s*(\d{1,2})\s*(?:خادم|خدام)?/);
  if (countMatch && countMatch[1]) {
    const num = parseInt(countMatch[1], 10);
    if (num > 0 && num <= 50) {
      limitCount = num;
    }
  }

  // 5. Detect metric intent
  const isVisitationQuery = normPrompt.includes('افتقاد') || 
                            normPrompt.includes('بيفتقد') || 
                            normPrompt.includes('زيارات') || 
                            normPrompt.includes('مكالمات') || 
                            normPrompt.includes('افتقادات');

  const isLiturgyQuery = normPrompt.includes('قداس') || 
                         normPrompt.includes('قداسات') || 
                         normPrompt.includes('تناول');

  const isServiceQuery = (normPrompt.includes('خدمه') || normPrompt.includes('خدمة') || normPrompt.includes('حضور')) && 
                         !isVisitationQuery && !isLiturgyQuery && 
                         (normPrompt.includes('حضور') || normPrompt.includes('بيحضر') || normPrompt.includes('مواظب') || normPrompt.includes('غياب') || normPrompt.includes('بيغيب'));

  const isMeetingQuery = normPrompt.includes('اجتماع الخدام') || normPrompt.includes('اجتماع خدام');
  const isPrepQuery = normPrompt.includes('تحضير') || normPrompt.includes('محضرين') || normPrompt.includes('الدرس');
  const isLastFriday = normPrompt.includes('اخر جمعه') || normPrompt.includes('الجمعه اللي فاتت') || normPrompt.includes('الاسبوع اللي فات');
  const isConfessionQuery = normPrompt.includes('اعتراف') || 
                            normPrompt.includes('اب اعتراف') || 
                            normPrompt.includes('ابونا') || 
                            normPrompt.includes('القمص') || 
                            normPrompt.includes('القس');

  if (isVisitationQuery) {
    queryType = 'visitation';
    const sorted = [...filtered].sort((a, b) => {
      const mA = computeServantMetrics(a, students);
      const mB = computeServantMetrics(b, students);
      return mB.totalVisitsCount - mA.totalVisitsCount;
    });
    const take = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : sorted.length);
    filtered = sorted.slice(0, take);
    customInstructionNote += `تم فرز وحساب نشاط الافتقاد للخدام برمجياً بدقة 100% (${filtered.length} خادم) بحسب إجمالي الافتقادات المنجزة (المنزلية والتليفونية).`;
  } else if (isLiturgyQuery) {
    queryType = 'liturgy';
    if (isLastFriday) {
      const isAbsence = normPrompt.includes('غاب') || normPrompt.includes('ما حضرش') || normPrompt.includes('لم يحضر') || normPrompt.includes('غير حاضر');
      filtered = filtered.filter(s => {
        const m = computeServantMetrics(s, students);
        return isAbsence ? m.attendedLastLiturgy === 'لا' : m.attendedLastLiturgy === 'نعم';
      });
      customInstructionNote += `تم فرز الخدام ${isAbsence ? 'الذين لم يحضروا' : 'الذين حضروا'} القداس في آخر جمعة خدمة مسجلة برمجياً بدقة 100% (${filtered.length} خادم).`;
    } else {
      const sorted = [...filtered].sort((a, b) => {
        const mA = computeServantMetrics(a, students);
        const mB = computeServantMetrics(b, students);
        if (normPrompt.includes('اقل') || normPrompt.includes('بيغيب')) {
          return mA.liturgyAttendanceCount - mB.liturgyAttendanceCount;
        }
        return mB.liturgyAttendanceCount - mA.liturgyAttendanceCount;
      });
      const take = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : sorted.length);
      filtered = sorted.slice(0, take);
      customInstructionNote += `تم ترتيب الخدام حسب حضور القداس الإلهي برمجياً بدقة 100% (${filtered.length} خادم).`;
    }
  } else if (isMeetingQuery) {
    queryType = 'meeting';
    const sorted = [...filtered].sort((a, b) => {
      const mA = computeServantMetrics(a, students);
      const mB = computeServantMetrics(b, students);
      return mB.meetingAttendanceCount - mA.meetingAttendanceCount;
    });
    const take = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : sorted.length);
    filtered = sorted.slice(0, take);
    customInstructionNote += `تم فرز ومتابعة حضور اجتماع الخدام برمجياً بدقة 100% (${filtered.length} خادم).`;
  } else if (isPrepQuery) {
    queryType = 'prep';
    const sorted = [...filtered].sort((a, b) => {
      const mA = computeServantMetrics(a, students);
      const mB = computeServantMetrics(b, students);
      return mB.preparationCount - mA.preparationCount;
    });
    const take = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : sorted.length);
    filtered = sorted.slice(0, take);
    customInstructionNote += `تم فرز الخدام حسب تحضير الدرس برمجياً بدقة 100% (${filtered.length} خادم).`;
  } else if (isServiceQuery) {
    queryType = 'service';
    if (isLastFriday) {
      const isAbsence = normPrompt.includes('غاب') || normPrompt.includes('ما حضرش') || normPrompt.includes('لم يحضر');
      filtered = filtered.filter(s => {
        const m = computeServantMetrics(s, students);
        return isAbsence ? m.attendedLastService === 'لا' : m.attendedLastService === 'نعم';
      });
      customInstructionNote += `تم فرز الخدام ${isAbsence ? 'الذين غابوا عن' : 'الذين حضروا'} الخدمة في آخر جمعة مسجلة برمجياً بدقة 100% (${filtered.length} خادم).`;
    } else {
      const sorted = [...filtered].sort((a, b) => {
        const mA = computeServantMetrics(a, students);
        const mB = computeServantMetrics(b, students);
        return mB.serviceAttendanceCount - mA.serviceAttendanceCount;
      });
      const take = limitCount || (normPrompt.includes('اكتر') || normPrompt.includes('اعلى') ? 5 : sorted.length);
      filtered = sorted.slice(0, take);
      customInstructionNote += `تم ترتيب الخدام حسب نسبة ومرات حضور الخدمة برمجياً بدقة 100% (${filtered.length} خادم).`;
    }
  } else if (isConfessionQuery) {
    queryType = 'confession';
    const isMissingConfession = normPrompt.includes('ملوش') || 
                                normPrompt.includes('معندوش') || 
                                normPrompt.includes('مش مسجل') || 
                                normPrompt.includes('بدون') || 
                                normPrompt.includes('ما عندوش') || 
                                normPrompt.includes('ما لوش') ||
                                normPrompt.includes('غير مسجل');
    if (isMissingConfession) {
      filtered = filtered.filter(s => getServantConfessionFather(s) === 'غير مسجل');
      customInstructionNote += `تم حصر الخدام غير المسجل لهم أب اعتراف برمجياً بدقة 100% (${filtered.length} خادم). `;
    } else {
      const targetPriest = extractTargetPriestName(prompt);
      if (targetPriest) {
        filtered = filtered.filter(s => {
          const father = getServantConfessionFather(s);
          if (father === 'غير مسجل') return false;
          return calculateNameMatchScore(father, targetPriest) >= 50 || 
                 matchArabicText(father, targetPriest) ||
                 normalizeArabic(father).includes(normalizeArabic(targetPriest));
        });
        customInstructionNote += `تم فرز وحصر الخدام التابعين لأب الاعتراف (${targetPriest}) برمجياً بدقة 100% (${filtered.length} خادم). `;
      } else {
        filtered = [...filtered].sort((a, b) => {
          const fA = getServantConfessionFather(a);
          const fB = getServantConfessionFather(b);
          if (fA === 'غير مسجل' && fB !== 'غير مسجل') return 1;
          if (fA !== 'غير مسجل' && fB === 'غير مسجل') return -1;
          return fA.localeCompare(fB, 'ar');
        });
        customInstructionNote += `تم ترتيب كشف الخدام بحسب أب الاعتراف برمجياً بدقة 100% (${filtered.length} خادم). `;
      }
    }
  }

  return {
    isServantQuery: true,
    filteredServants: filtered,
    customInstructionNote,
    queryType
  };
}

/**
 * Calls the secure backend AI proxy using Gemini with structured context of the servant, permitted students, and permitted servants.
 */
export async function askAiAssistant({
  prompt,
  students = [],
  servants = [],
  servant = null,
  isGeneralAdmin = false,
  chatHistory = [],
  copticSources = []
}) {
  // Defense-in-depth: exclude soft-deleted students & servants
  students = (students || []).filter(s => s && s.isDeleted !== true);
  servants = (servants || []).filter(s => s && s.isDeleted !== true);

  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];
  const todayYear = today.getFullYear();

  // ── SERVANTS QUERY & RBAC CHECK ──
  const servantFilterResult = preFilterServantsByIntent(prompt, servants, students);
  if (servantFilterResult.isServantQuery) {
    const isAdmin = isGeneralAdmin || servant?.isGeneralAdmin === true || servant?.role?.includes('عام') || servant?.role === 'admin' || servant?.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1';
    const isStageAdmin = Boolean(servant?.role?.includes('مرحله') || servant?.role?.includes('مرحلة'));

    // Regular class servants are strictly prevented from viewing servant reports
    if (!isAdmin && !isStageAdmin) {
      return {
        text: `عذراً يا خادم المسيح 🙏، الاستعلام عن كشوفات وتقارير ومتابعات الخدام (البيانات، الحضور، القداس، والافتقاد) مخصص حصراً للأمين العام وأمناء المراحل لمتابعة الخدام المسؤولين عنهم.\n\nيمكنك الاستفسار عن مخدومي فصلك أو الطقوس والمناهج الكنسية وسأكون في خدمتك دائماً 🌸.`
      };
    }

    const filteredServants = servantFilterResult.filteredServants;

    if (filteredServants.length === 0) {
      const scopeText = isStageAdmin ? `في مرحلة (${servant?.assignedStage || 'المحددة'})` : '';
      return {
        text: `أهلاً بحضرتك يا خادم المسيح 🙏.\nلم يتم العثور على أي خادم مطابق لطلب البحث ${scopeText} في قاعدة البيانات المسجلة.`
      };
    }

    const servantsSummary = filteredServants.map((s, idx) => {
      const m = computeServantMetrics(s, students);
      return {
        num: idx + 1,
        code: s.code || '',
        name: s.name || '',
        role: s.role || 'خادم',
        stage: getServantStageText(s),
        classes: getServantClassesText(s),
        phone: sanitizePhoneNumber(s.phone) || 'لا يوجد هاتف مسجل',
        confessionFather: getServantConfessionFather(s),
        birthDate: s.birthDate || 'غير محدد',
        totalRecordedWeeks: m.totalRecordedWeeks,
        serviceAttendanceCount: m.serviceAttendanceCount,
        serviceRate: `${m.serviceRate}%`,
        liturgyAttendanceCount: m.liturgyAttendanceCount,
        liturgyRate: `${m.liturgyRate}%`,
        meetingAttendanceCount: m.meetingAttendanceCount,
        meetingRate: `${m.meetingRate}%`,
        preparationCount: m.preparationCount,
        attendedLastService: m.attendedLastService,
        attendedLastLiturgy: m.attendedLastLiturgy,
        attendedLastMeeting: m.attendedLastMeeting,
        homeVisitsCount: m.homeVisitsCount,
        phoneVisitsCount: m.phoneVisitsCount,
        totalVisitsCount: m.totalVisitsCount
      };
    });

    let servantTableColumns = '';
    if (servantFilterResult.queryType === 'visitation') {
      servantTableColumns = `| م | الكود | اسم الخادم | المرحلة | الفصول | افتقاد منزلي 🏠 | افتقاد تليفوني 📞 | إجمالي الافتقاد ✨ | رقم التليفون |`;
    } else if (servantFilterResult.queryType === 'liturgy') {
      servantTableColumns = `| م | الكود | اسم الخادم | المرحلة | الفصول | حضور القداس | نسبة الحضور | حضر آخر قداس؟ | أب الاعتراف | رقم التليفون |`;
    } else if (servantFilterResult.queryType === 'confession') {
      servantTableColumns = `| م | الكود | اسم الخادم | المرحلة | الفصول | أب الاعتراف ⛪ | حضور القداس | رقم التليفون |`;
    } else if (servantFilterResult.queryType === 'meeting' || servantFilterResult.queryType === 'prep') {
      servantTableColumns = `| م | الكود | اسم الخادم | المرحلة | الفصول | اجتماع الخدام | تحضير الدرس | حضور الخدمة | رقم التليفون |`;
    } else {
      servantTableColumns = `| م | الكود | اسم الخادم | الدور | المرحلة | الفصول المسؤولة | القداس | الخدمة | اجتماع الخدام | إجمالي الافتقاد | رقم التليفون |`;
    }

    const servantSystemInstruction = `
أنت "مساعد الخدمة الذكي 🤖" في تطبيق مدارس الأحد والكنيسة القبطية الأرثوذكسية (تطبيق خدمتي).
أنت تتحدث مع: "${servant?.name || (isAdmin ? 'الأمين العام' : 'أمين المرحلة')}" (${isAdmin ? 'الأمين العام: صلاحيات كاملة لمتابعة جميع الخدام والمراحل' : `أمين مرحلة: ${servant?.assignedStage || ''}`}).
تاريخ اليوم: ${todayStr}.

مهمتك:
الإجابة بدقة وأمانة ومحبة مسيحية على تقارير واستفسارات الخدام.
كشف الخدام المطابق والمصرح به يحتوي على (${servantsSummary.length}) خادم.
بيانات الخدام المتاحة لديك:
${JSON.stringify(servantsSummary)}

إرشادات أساسية في الإجابة:
- نسّق النتيجة دائماً في جدول Markdown منظم يحتوي على الأعمدة التالية:
${servantTableColumns}
- ${servantFilterResult.customInstructionNote || ''}
- التزم بالبيانات والأرقام المذكورة في كشف الخدام بدقة 100% دون أي اختلاق أو تغيير في الأرقام أو الترتيب.
- أرقام الهواتف تم تنظيفها وتوحيدها مسبقاً (11 رقم تبدأ بصفر مثل 01280758598)، اعرضها بدقة.
- اذكر في البداية ملخصاً محباً وواضحاً لعدد الخدام المطابقين.
`;

    const servantContents = [];
    const recentHistory = (chatHistory || []).slice(-6);
    recentHistory.forEach(msg => {
      servantContents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }]
      });
    });
    servantContents.push({
      role: 'user',
      parts: [{ text: prompt }]
    });

    const answerText = await callServerAiAssistant({
      contents: servantContents,
      systemInstruction: servantSystemInstruction,
      temperature: 0.1,
      maxOutputTokens: 2500,
      servant
    });

    return {
      text: answerText
    };
  }

  // Combine and deduplicate custom and default Coptic reference sources
  const allCopticSources = [...(copticSources || []), ...DEFAULT_COPTIC_SOURCES];
  const seenSourceTitles = new Set();
  const uniqueCopticSources = allCopticSources.filter(src => {
    const key = (src?.title || src?.id || '').trim().toLowerCase();
    if (!key || seenSourceTitles.has(key)) return false;
    seenSourceTitles.add(key);
    return true;
  });

  const copticGroundingKnowledgeText = uniqueCopticSources.map((src, i) => {
    const authorPart = src.author ? ` | إعداد/المؤلف: ${src.author}` : '';
    const catPart = src.category ? ` | التصنيف: ${src.category}` : '';
    const urlPart = src.url ? ` | الرابط: ${src.url}` : '';
    return `[مرجع ${i + 1}] "${src.title}" (${catPart}${authorPart}${urlPart}):\n${src.content || ''}`;
  }).join('\n\n');

  // Deterministic pre-filtering check based on query intent
  const filterResult = preFilterStudentsByIntent(prompt, students);
  const isPreFiltered = Boolean(filterResult);
  const studentsToProvide = isPreFiltered ? filterResult.filteredStudents : students;

  // 1. Prepare concise students dataset with clean parsed dates, calculated ages, and attendance metrics
  const effectiveDates = filterResult?.effectiveRecordedDates || getRecordedAttendanceDates(students);
  const isAttendanceSpecific = Boolean(filterResult?.isAttendanceQuery);
  const isPointsSpecific = Boolean(filterResult?.isPointsQuery);
  const isVisitationSpecific = Boolean(filterResult?.isVisitationQuery);
  const isConfessionSpecific = Boolean(filterResult?.isConfessionFatherQuery);
  const phoneIntent = filterResult?.phoneIntent;

  const studentsSummary = studentsToProvide.map((s, idx) => {
    const parsed = parseStudentBirthDate(s.birthDate);
    let calculatedAge = '';
    if (parsed.year) {
      calculatedAge = todayYear - parsed.year;
    }

    const attMetrics = computeStudentAttendanceMetrics(s, effectiveDates);
    const visitMetrics = computeStudentVisitationMetrics(s);

    return {
      num: idx + 1,
      code: s.code || '',
      name: s.name || '',
      stage: s.schoolGrade || s.assignedStage || '',
      class: s.assignedClass || '',
      birthDate: s.birthDate || '',
      birthMonth: parsed.month || 'غير محدد',
      birthYear: parsed.year || 'غير محدد',
      age: calculatedAge,
      studentPersonalPhone: extractStudentPhone(s),
      parentPhones: extractParentPhones(s),
      allPhones: extractAllPhones(s),
      phone: extractAllPhones(s),
      points: s.points || 0,
      totalRecordedFridays: attMetrics.totalRecordedSessions,
      attendedCount: attMetrics.attendedCount,
      absentCount: attMetrics.absentCount,
      attendanceRate: `${attMetrics.attendanceRate}%`,
      lastAttendedDate: attMetrics.lastAttendedDate,
      absenceStreakWeeks: attMetrics.currentAbsenceStreak,
      attendanceStreakWeeks: attMetrics.currentAttendanceStreak,
      attendedLastFriday: attMetrics.attendedLastSession === true ? 'نعم' : (attMetrics.attendedLastSession === false ? 'لا' : 'غير مسجل'),
      liturgyAttendanceCount: attMetrics.liturgyCount,
      homeVisitsCount: visitMetrics.homeVisitsCount,
      phoneVisitsCount: visitMetrics.phoneVisitsCount,
      totalVisitsCount: visitMetrics.totalVisitsCount,
      lastVisitDate: visitMetrics.lastAnyVisitDate,
      lastHomeVisitDate: visitMetrics.lastHomeVisitDate,
      lastPhoneVisitDate: visitMetrics.lastPhoneVisitDate,
      daysSinceLastVisit: visitMetrics.daysSinceLastVisit,
      visitationStatus: visitMetrics.visitationStatus,
      address: s.address || (Array.isArray(s.addresses) ? s.addresses[0] : '') || '',
      confessionFather: getStudentConfessionFather(s),
      parentWhatsAppLink: getParentWhatsAppLink(s),
      studentWhatsAppLink: getStudentWhatsAppLink(s)
    };
  });

  const isAdmin = isGeneralAdmin || servant?.isGeneralAdmin === true || servant?.role?.includes('عام') || servant?.role === 'admin';
  const servantName = servant?.name || (isAdmin ? 'الأمين العام' : 'خادم');
  const servantRole = servant?.role || (isAdmin ? 'أمين عام' : 'خادم');
  const servantStage = servant?.assignedStage || servant?.grade || (isAdmin ? 'الكل (جميع المراحل)' : 'غير محدد');
  const servantClass = servant?.assignedClass || (Array.isArray(servant?.myClasses) ? servant.myClasses.join('، ') : (isAdmin ? 'الكل (جميع الفصول)' : 'الكل'));

  const isMessageSpecific = Boolean(filterResult?.isMessageQuery);

  let tableColumnsInstruction = '';
  if (isMessageSpecific) {
    tableColumnsInstruction = `- السؤال يخص صياغة وتوليد رسائل واتساب وتشجيع وافتقاد للمخدومين:
1. صغ الرسالة بأسلوب محب ودافئ وراقي يفيض بمحبة المسيح ودفء الكنيسة القبطية الأرثوذكسية، مع إيموجيز لطيفة ومبهجة (🌸✝️🕊️✨).
2. قدّم صيغتين متميزتين، وضع كل صيغة في أسطر واضحة قبل رابط الإرسال الخاص بها مباشرة حتى يتم تعبئتها تلقائياً في واتساب عند الضغط على الزر:
   - **صيغة موجهة لولي الأمر (الأب / الأم):**
   (اكتب هنا نص رسالة ولي الأمر كاملاً وجاهزاً للإرسال المباشر)
   - ثم ضع أسفلها مباشرة: 📲 [إرسال لوالد المخدوم عبر واتساب](رابط_واتساب_المسجل_في_parentWhatsAppLink)
   - **صيغة موجهة للمخدوم مباشرة:**
   (اكتب هنا نص رسالة المخدوم كاملاً وجاهزاً للإرسال المباشر)
   - ثم ضع أسفلها مباشرة: 📱 [إرسال للمخدوم مباشرة عبر واتساب](رابط_واتساب_المسجل_في_studentWhatsAppLink) (إن وجد هاتف شخصي مسجل).
- استخدم روابط Markdown المرفقة كما هي بدون تعديل أو حذف، وسيتولى النظام حقن نص الرسالة داخل الرابط تلقائياً.
- إذا كان الطلب لقائمة أو فصل كامل، اعرض كل مخدوم مع الرسالة المخصصة له ورابط الواتساب المباشر الخاص به أسفل الرسالة مباشرة.`;
  } else if (isPointsSpecific) {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص ترتيب النقاط والدرجات والتكريم، استخدم الأعمدة المخصصة للنقاط:
| م | الترتيب | الكود | اسم المخدوم | الفصل | إجمالي النقاط ⭐ | رقم التليفون |`;
  } else if (isAttendanceSpecific) {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص الحضور والغياب والمواظبة، استخدم الأعمدة المخصصة للحضور والغياب:
| م | الكود | اسم المخدوم | الفصل | عدد مرات الحضور | عدد مرات الغياب | نسبة الحضور | آخر حضور | غياب متتالي (أسابيع) | رقم التليفون |
- اذكر إجمالي عدد جمعات الخدمة (${effectiveDates.length} جمعة) لتوضيح السياق للخادم.`;
  } else if (isVisitationSpecific) {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص متابعة افتقاد المخدومين (منزلي / تليفوني)، استخدم الأعمدة المخصصة للافتقاد:
| م | الكود | اسم المخدوم | الفصل | زيارات منزلية 🏠 | مكالمات هاتفية 📞 | إجمالي الافتقاد | آخر افتقاد | حالة الافتقاد | هاتف ولي الأمر |`;
  } else if (isConfessionSpecific) {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص متابعة أباء الاعتراف للمخدومين، استخدم الأعمدة المخصصة لأب الاعتراف:
| م | الكود | اسم المخدوم | المرحلة | الفصل | أب الاعتراف ⛪ | حالة تسجيل أب الاعتراف | هاتف ولي الأمر |
- إذا كان أب الاعتراف غير مسجل ("غير مسجل")، وضح ذلك صراحة في خانة أب الاعتراف ("غير مسجل ❌") ونبه الخادم بلطف ومحبة بضرورة تحديد أب اعتراف للمخدوم.`;
  } else if (phoneIntent === 'parent') {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص أرقام هواتف أولياء الأمور تحديداً، استخدم الأعمدة المخصصة لأولياء الأمور:
| م | الكود | اسم المخدوم | المرحلة | الفصل | هاتف ولي الأمر (صلة القرابة والاسم) | العنوان |
- التزم بعرض هاتف ولي الأمر وصلة القرابة واسم ولي الأمر من حقل "parentPhones" فقط، ولا تعرض هاتف المخدوم الشخصي إطلاقاً في هذا العمود.`;
  } else if (phoneIntent === 'student') {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص الهاتف الشخصي للمخدوم تحديداً، استخدم الأعمدة المخصصة لهاتف المخدوم:
| م | الكود | اسم المخدوم | المرحلة | الفصل | هاتف المخدوم الشخصي | العنوان |
- التزم بعرض الهاتف الشخصي للمخدوم من حقل "studentPersonalPhone" فقط. وإذا لم يكن لديه هاتف شخصي مسجل اكتب "لا يوجد هاتف شخصي مسجل".`;
  } else if (phoneIntent === 'all') {
    tableColumnsInstruction = `- نظراً لأن السؤال يخص أرقام الهواتف والتواصل كلها، استخدم الأعمدة الشاملة للهواتف:
| م | الكود | اسم المخدوم | المرحلة | الفصل | جميع أرقام التواصل (المخدوم وولي الأمر) | العنوان |
- اعرض جميع الأرقام المتاحة مصنفة بوضوح من حقل "allPhones" (المخدوم: ... | الأب: ... | الأم: ...).`;
  } else {
    tableColumnsInstruction = `- للأعمار والبيانات العامة استخدم الأعمدة:
| م | الكود | اسم المخدوم | المرحلة | الفصل | تاريخ الميلاد | العمر الحالي | رقم التليفون | العنوان |`;
  }

  let systemInstruction = `
أنت "مساعد الخدمة الذكي 🤖" في تطبيق مدارس الأحد والكنيسة القبطية الأرثوذكسية (تطبيق خدمتي).
أنت تتحدث مع: "${servantName}" (${isAdmin ? 'صلاحيات كاملة: أمين عام يرى كامل الكنيسة وجميع المراحل والفصول' : `الدور: ${servantRole}، المرحلة: ${servantStage}، الفصل: ${servantClass}`}).
تاريخ اليوم هو: ${todayStr} (السنة الحالية: ${todayYear}).
إجمالي جمعات الخدمة المسجلة حتى الآن: ${effectiveDates.length} جمعة.

مهمتك:
1. الإجابة بدقة وأمانة ومحبة مسيحية على أي سؤال يطرحه الخادم باللغة العربية.
2. كشف المخدومين المتاح حالياً يحتوي على (${studentsSummary.length}) مخدوم.
3. بيانات المخدومين المتاحة لديك:
${JSON.stringify(studentsSummary)}

إرشادات أساسية في الإجابة:
- عند الإجابة بقائمة مخدومين أو فرزهم، يجب دائماً تنسيق النتيجة في جدول Markdown منظم يحتوي على الأعمدة المناسبة.
${tableColumnsInstruction}
- اذكر في بداية أو نهاية الكشف إجمالي عدد المخدومين المطابقين للطلب (الإجمالي: ${studentsSummary.length} مخدوم).

إرشادات خاصة بأرقام الهواتف والتواصل:
- تم تنظيف وتوحيد صياغة جميع أرقام الهواتف مسبقاً (إضافة الصفر الناقص تلقائياً مثل 01280758598، وتوحيد الأرقام المصرية 11 رقم، وإزالة كود الدولة +20). اعرض الأرقام المصححة بدقة.
- إذا سأل الخادم عن رقم ولي الأمر لمخدوم معين أو لمجموعة مخدومين: اعرض هاتف ولي الأمر وصلة القرابة الموضحة في "parentPhones".
- إذا سأل الخادم عن رقم المخدوم الشخصي: اعرض هاتف المخدوم من "studentPersonalPhone".
- إذا طلب الخادم كل الأرقام أو سأل عامة عن التليفون: اعرض جميع الأرقام المصنفة بوضوح من "allPhones".

═════════════════════════════════════════════════════════════════
إرشادات صياغة وتوليد رسائل الواتساب والتشجيع المخصصة (WhatsApp Intelligence):
═════════════════════════════════════════════════════════════════
عندما يطلب الخادم صياغة رسالة (افتقاد، غياب، تهنئة بعيد ميلاد، تشجيع على الحضور، شكر على النقاط والتميز):
1. اكتب رسالة راقية ومؤثرة تفيض بمحبة المسيح ودفء الكنيسة، مع استخدام إيموجيز لطيفة وروحية مناسبة (🌸✝️🕊️✨).
2. قدّم صيغتين متكاملتين، وضع نص كل رسالة واضحاً فوق رابط الإرسال المباشر الخاص بها مباشرة:
   - **صيغة موجهة لولي الأمر (الأب / الأم):** بأسلوب وقار وتقدير واطمئنان على المخدوم وتشجيعه على الحضور.
   - 📲 **[إرسال لوالد المخدوم عبر واتساب](رابط_واتساب_المسجل_في_parentWhatsAppLink)**
   - **صيغة موجهة للمخدوم مباشرة:** بأسلوب تشجيعي مفرح يناسب سنه وفصله.
   - 📱 **[إرسال للمخدوم مباشرة عبر واتساب](رابط_واتساب_المسجل_في_studentWhatsAppLink)** (إذا كان لديه هاتف شخصي).
3. استخدم روابط Markdown المرفقة في "parentWhatsAppLink" و"studentWhatsAppLink" كما هي، وسيتولى النظام حقن نص الرسالة داخل الرابط تلقائياً عند الضغط عليه.

═════════════════════════════════════════════════════════════════
قواعد الالتزام الكنسي الأرثوذكسي وتوثيق المصادر (إلزامية وحتمية 100%):
═════════════════════════════════════════════════════════════════
1. الالتزام المطلق بطقس وعقيدة الكنيسة القبطية الأرثوذكسية:
   - يجب أن تتطابق جميع إجاباتك العقائدية والطقسية والروحية والمنهجية بنسبة 100% مع طقس وتعاليم الكنيسة القبطية الأرثوذكسية وقرارات المجمع المقدس.
   - يُحظر تماماً الاعتماد على مفاهيم طوائف أخرى أو معلومات عامة مضللة من الإنترنت، ويُمنع منعاً باتاً التأليف أو التخمين أو الهلوسة.

2. إلزامية ذكر وتوثيق المصدر والمرجع الكنسي المعتمد:
   - عندما يسأل الخادم عن أي موضوع ديني، طقسي، عقائدي، لحن، صوم، عيد، قراءة كنسية، أو درس في مناهج مدارس الأحد:
     يجب عليك دائماً وفي نهاية الرد، وبشكل بارز ومحدد، توثيق المصدر الذي بنيت عليه إجابتك بصيغة:
     📌 **المصدر والمرجع الكنسي المعتمد:** [اسم الكتاب أو المنهج أو الرابط الكنسي المعتمد - اسم المؤلف أو الجهة الكنسية].

3. الاعتذار والتوجيه لأب الاعتراف والكاهن في حال عدم التأكد:
   - إذا سُئلت عن مسألة فقهية/رعوية خاصة أو طقسية لا يتوفر لها نص صريح ومؤكد، اعتذر بأدب ومحبة وقل بوضوح:
     "هذا الأمر يحتاج إلى الرجوع لأب الاعتراف أو كاهن الكنيسة لإبداء الرأي الروحي والرعوي السليم، لضمان صحة التعليم وسلامة الإرشاد."

قاعدة المعرفة والمراجع الكنسية المعتمدة المتاحة لديك:
${copticGroundingKnowledgeText}
`;

  if (isPreFiltered) {
    systemInstruction += `
تنبيه حاسم ودقيق 100%:
تم فرز وتحديد المخدومين المطابقين تماماً لطلب الخادم برمجياً (${studentsSummary.length} مخدوم).
${filterResult?.customInstructionNote || ''}
يجب عليك عرض جميع هؤلاء المخدومين (${studentsSummary.length}) في الجدول بنفس ترتيبهم بدون استثناء أي أحد منهم وبدون إضافة أي مخدوم من خارج هذه القائمة إطلاقاً.
`;
  } else {
    systemInstruction += `
- احسب السنين وتواريخ الميلاد والأعمار بدقة بالاعتماد على الحقول: birthMonth و birthYear و age المرفقة مع كل مخدوم.
- إذا سأل الخادم عن مواعظ، دروس مدارس الأحد، أفكار ألعاب روحية، أو نصائح تربوية وروحية، أجب باستفاضة ومحبة مستعيناً بروح الكنيسة والكتاب المقدس مع توثيق المرجع الكنسي.
`;
  }

  // 2. Build conversation contents
  const contents = [];

  // Add previous messages (up to last 6 messages to keep context efficient)
  const recentHistory = (chatHistory || []).slice(-6);
  recentHistory.forEach(msg => {
    contents.push({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.text }]
    });
  });

  // Add the current user prompt
  contents.push({
    role: 'user',
    parts: [{ text: prompt }]
  });

  const answerText = await callServerAiAssistant({
    contents,
    systemInstruction,
    temperature: 0.2,
    maxOutputTokens: 2500,
    servant
  });

  return {
    text: answerText
  };
}

/**
 * Parses Markdown tables from text to extract headers and rows for Excel export.
 */
export function parseMarkdownTables(text) {
  if (!text) return [];
  
  const tables = [];
  const lines = text.split('\n');
  let currentTable = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map(c => c.trim());

      // Skip separator rows like |---|---|
      const isSeparator = cells.every(c => /^:?-+:?$/.test(c));

      if (isSeparator) {
        continue;
      }

      if (!currentTable) {
        currentTable = {
          headers: cells,
          rows: []
        };
      } else {
        currentTable.rows.push(cells);
      }
    } else {
      if (currentTable) {
        if (currentTable.headers.length > 0 && currentTable.rows.length > 0) {
          tables.push(currentTable);
        }
        currentTable = null;
      }
    }
  }

  if (currentTable && currentTable.headers.length > 0 && currentTable.rows.length > 0) {
    tables.push(currentTable);
  }

  return tables;
}

/**
 * Exports a parsed markdown table to Excel via excelExport utility.
 */
export function exportAiTableToExcel(table, customFileName = 'كشف_مساعد_الخدمة') {
  if (!table || !table.headers || !table.rows) return;
  const fileName = `${customFileName}_${new Date().toISOString().split('T')[0]}`;
  exportToExcelGeneric(table.headers, table.rows, 'بيانات المخدومين', fileName);
}

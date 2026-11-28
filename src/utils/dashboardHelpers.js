/**
 * dashboardHelpers.js
 * ────────────────────────────────────────────────────────────────────────────
 * دوال مشتركة بين AdminDashboard و ServantDashboard.
 * نقلها هنا يحذف التكرار ويضمن أي تعديل مستقبلي يأثر على الاثنين مرة واحدة.
 */

// ── 1. تطبيع النص العربي ─────────────────────────────────────────────────────
export const normalizeArabic = (str) => {
    if (!str) return '';
    return str
        .replace(/[أإآا]/g, 'ا')
        .replace(/[ىي]/g, 'ي')
        .replace(/[ةه]/g, 'ه')
        .trim();
};

export const convertArabicNumerals = (s) =>
    String(s || '').replace(/[٠١٢٣٤٥٦٧٨٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

// ── 2. تنظيف تاريخ الميلاد من أي صيغة ممكنة ──────────────────────────────
export const sanitizeBirthDate = (rawDate, stage) => {
    if (!rawDate) return '';
    const str = String(rawDate).trim();
    if (!str) return '';

    const convertArabicNumerals = (s) =>
        s.replace(/[٠١٢٣٤٥٦٧٨٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

    const cleanArabicText = (text) =>
        text
            .replace(/[أإآا]/g, 'ا')
            .replace(/[ىي]/g, 'ي')
            .replace(/[ةه]/g, 'ه')
            .trim();

    const getApproximateYearForStage = (stg) => {
        const currentYear = new Date().getFullYear();
        const normStage = cleanArabicText(stg || '');
        if (normStage.includes('حضانه') || normStage.includes('ملائكه')) return currentYear - 4;
        if (normStage.includes('ابتدائي') || normStage.includes('ابتدائى')) return currentYear - 9;
        if (normStage.includes('اعدادي') || normStage.includes('اعدادى')) return currentYear - 13;
        if (normStage.includes('ثانوي') || normStage.includes('ثانوى')) return currentYear - 16;
        return currentYear - 10;
    };

    let cleanedStr = convertArabicNumerals(str);
    let normalized = cleanedStr.replace(/[/\\]/g, '-');

    // Excel serial number
    if (/^\d{5}$/.test(normalized)) {
        const excelDate = Number(normalized);
        const dateObj = new Date((excelDate - 25569) * 86400 * 1000);
        if (!isNaN(dateObj.getTime())) return dateObj.toISOString().split('T')[0];
    }

    // YYYY-MM-DD
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(normalized)) {
        const [y, m, d] = normalized.split('-');
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }

    // DD-MM-YYYY
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(normalized)) {
        const [d, m, y] = normalized.split('-');
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }

    // Arabic Month Names
    const rawMonthsMap = {
        'يناير': '01', 'كانون الثاني': '01',
        'فبراير': '02', 'شباط': '02',
        'مارس': '03', 'آذار': '03',
        'ابريل': '04', 'أبريل': '04', 'نيسان': '04',
        'مايو': '05', 'أيار': '05',
        'يونيو': '06', 'حزيران': '06',
        'يوليو': '07', 'تموز': '07',
        'اغسطس': '08', 'أغسطس': '08', 'آب': '08',
        'سبتمبر': '09', 'أيلول': '09',
        'اكتوبر': '10', 'أكتوبر': '10', 'تشرين الأول': '10', 'تشرين الاول': '10',
        'نوفمبر': '11', 'تشرين الثاني': '11',
        'ديسمبر': '12', 'كانون الأول': '12', 'كانون الاول': '12'
    };

    const normalizedMonthsMap = {};
    Object.keys(rawMonthsMap).forEach(key => {
        normalizedMonthsMap[cleanArabicText(key)] = rawMonthsMap[key];
    });

    const normInput = cleanArabicText(cleanedStr.toLowerCase());
    const monthKeys = Object.keys(normalizedMonthsMap).sort((a, b) => b.length - a.length);
    let matchedMonthNum = null;
    let matchedMonthKey = null;

    for (const key of monthKeys) {
        if (normInput.includes(key)) {
            matchedMonthNum = normalizedMonthsMap[key];
            matchedMonthKey = key;
            break;
        }
    }

    if (matchedMonthNum) {
        const numbersStr = normInput.replace(matchedMonthKey, ' ');
        const digits = numbersStr.match(/\d+/g) || [];
        let day = '01';
        let year = null;

        if (digits.length >= 2) {
            const first = parseInt(digits[0], 10);
            const second = parseInt(digits[1], 10);
            if (digits[0].length === 4) {
                year = digits[0];
                day = String(second).padStart(2, '0');
            } else if (digits[1].length === 4) {
                year = digits[1];
                day = String(first).padStart(2, '0');
            } else {
                if (first > 31) {
                    year = String(first + (first < 50 ? 2000 : 1900));
                    day = String(second).padStart(2, '0');
                } else if (second > 31) {
                    year = String(second + (second < 50 ? 2000 : 1900));
                    day = String(first).padStart(2, '0');
                } else {
                    year = String(second + 2000);
                    day = String(first).padStart(2, '0');
                }
            }
        } else if (digits.length === 1) {
            const val = parseInt(digits[0], 10);
            if (digits[0].length === 4) {
                year = digits[0];
                day = '01';
            } else if (val > 31) {
                year = String(val + (val < 50 ? 2000 : 1900));
                day = '01';
            } else {
                day = String(val).padStart(2, '0');
                year = String(getApproximateYearForStage(stage));
            }
        } else {
            day = '01';
            year = String(getApproximateYearForStage(stage));
        }

        return `${year}-${matchedMonthNum}-${day}`;
    }

    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];

    return str;
};

// ── 3. الكشف التلقائي عن أعمدة Excel ────────────────────────────────────────
export const autoDetectMappings = (headers) => {
    const mappings = {
        name: '',
        birthDate: '',
        fatherOfConfession: '',
        phone: '',
        addressColumns: [''],
        fatherPhone: '',
        motherPhone: ''
    };

    headers.forEach(h => {
        const cleanH = normalizeArabic(String(h || ''));
        if (cleanH.includes('الاسم') || cleanH.includes('اسم')) {
            mappings.name = h;
        } else if (cleanH.includes('تاريخ الميلاد') || cleanH.includes('ميلاد')) {
            mappings.birthDate = h;
        } else if (
            (cleanH.includes('رقم') || cleanH.includes('تليفون') || cleanH.includes('موبايل') || cleanH.includes('هاتف')) &&
            (cleanH.includes('اب') || cleanH.includes('والد') || cleanH.includes('father'))
        ) {
            mappings.fatherPhone = h;
        } else if (
            (cleanH.includes('رقم') || cleanH.includes('تليفون') || cleanH.includes('موبايل') || cleanH.includes('هاتف')) &&
            (cleanH.includes('ام') || cleanH.includes('والدة') || cleanH.includes('mother'))
        ) {
            mappings.motherPhone = h;
        } else if (cleanH.includes('الهاتف') || cleanH.includes('تليفون') || cleanH.includes('موبايل') || cleanH.includes('رقم')) {
            mappings.phone = h;
        } else if (cleanH.includes('اعتراف') || cleanH.includes('ابونا') || cleanH.includes('اب الاعتراف')) {
            mappings.fatherOfConfession = h;
        }
    });

    const addrCol = headers.find(h => normalizeArabic(String(h || '')).includes('العنوان'));
    if (addrCol) mappings.addressColumns = [addrCol];

    return mappings;
};

// ── 4. حساب streak المواظبة (نظام الـ 4 أسابيع والشعلة) ──────────────────────────
export const parseLocalDate = (dateInput) => {
    if (!dateInput) return null;
    if (dateInput instanceof Date) {
        const d = new Date(dateInput);
        d.setHours(0, 0, 0, 0);
        return isNaN(d.getTime()) ? null : d;
    }
    const str = String(dateInput).trim().split('T')[0];
    const parts = str.split('-');
    if (parts.length >= 3) {
        const y = Number(parts[0]);
        const m = Number(parts[1]) - 1;
        const d = Number(parts[2]);
        const dt = new Date(y, m, d, 0, 0, 0, 0);
        return isNaN(dt.getTime()) ? null : dt;
    }
    const fallback = new Date(dateInput);
    fallback.setHours(0, 0, 0, 0);
    return isNaN(fallback.getTime()) ? null : fallback;
};

export const calculateStreak = (dates, referenceDate = new Date()) => {
    if (!dates || dates.length === 0) return 0;

    const validDates = dates
        .map(parseLocalDate)
        .filter(Boolean)
        .sort((a, b) => b.getTime() - a.getTime());

    if (validDates.length === 0) return 0;

    const ref = parseLocalDate(referenceDate) || new Date();
    ref.setHours(0, 0, 0, 0);

    const latest = validDates[0];
    const diffDays = Math.round((ref.getTime() - latest.getTime()) / (1000 * 60 * 60 * 24));

    // إذا مر أكثر من 7 أيام (مثلاً يوم السبت بعد الجمعة حيث diffDays = 8):
    // تتلغي الشعلة ليلة الجمعة الساعة 12 منتصف الليل (مع بداية السبت)
    if (diffDays > 7) {
        return 0;
    }

    let streak = 1;
    let current = latest;

    for (let i = 1; i < validDates.length; i++) {
        const prev = validDates[i];
        const diff = Math.round((current.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));

        if (diff >= 6 && diff <= 8) {
            streak++;
            current = prev;
        } else if (diff < 6) {
            // نفس الأسبوع (تكرار أو حضور قداس)، نتخطى
            continue;
        } else {
            // انقطاع في المواظبة
            break;
        }
    }

    return streak;
};

export const getEffectiveStreak = (student, referenceDate = new Date()) => {
    if (!student) return 0;
    return calculateStreak(student.attendance || [], referenceDate);
};

/**
 * حساب تفاصيل المكافأة لكل محطة من مضاعفات الـ 4 أسابيع:
 * - المحطة الفردية (1 = 4 أسابيع، 3 = 12 أسبوع، 5 = 20 أسبوع...): مكافأة الـ 4 أسابيع (افتراضياً 25 صفة)
 * - المحطة الزوجية (2 = 8 أسابيع، 4 = 16 أسبوع، 6 = 24 أسبوع...): مكافأة الـ 8 أسابيع (افتراضياً 50 صفة)
 */
export const getStreakMilestoneInfo = (milestoneNumber, config = {}) => {
    const num = Math.max(1, Number(milestoneNumber) || 1);
    const fourWeeksPoints = config?.fourWeeksPoints !== undefined && config?.fourWeeksPoints !== ''
        ? Number(config.fourWeeksPoints)
        : 25;
    const eightWeeksPoints = config?.eightWeeksPoints !== undefined && config?.eightWeeksPoints !== ''
        ? Number(config.eightWeeksPoints)
        : 50;
    const isEightWeeks = num % 2 === 0;
    const points = isEightWeeks ? eightWeeksPoints : fourWeeksPoints;
    const cycleWeeks = isEightWeeks ? 8 : 4;
    const cycleLabel = isEightWeeks ? '8 أسابيع' : '4 أسابيع';
    const totalWeeks = num * 4;

    return {
        milestoneNumber: num,
        isEightWeeks,
        points,
        cycleWeeks,
        cycleLabel,
        totalWeeks,
        fourWeeksPoints,
        eightWeeksPoints
    };
};

/**
 * حساب موقع الطالب الحالي داخل دورة الـ (4 أسابيع ثم 8 أسابيع ثم تعاد من الـ 4 أسابيع عند الأسبوع 9..12 وهكذا)
 */
export const getStreakCycleProgress = (effectiveStreak, config = {}) => {
    const streak = Math.max(0, Number(effectiveStreak) || 0);
    const fourWeeksPoints = config?.fourWeeksPoints !== undefined && config?.fourWeeksPoints !== ''
        ? Number(config.fourWeeksPoints)
        : 25;
    const eightWeeksPoints = config?.eightWeeksPoints !== undefined && config?.eightWeeksPoints !== ''
        ? Number(config.eightWeeksPoints)
        : 50;

    if (streak === 0) {
        return {
            streak: 0,
            cycleStreak: 0,
            targetWeeks: 4,
            targetLabel: '4 أسابيع',
            targetPoints: fourWeeksPoints,
            remainingWeeks: 4,
            cycleRound: 1
        };
    }

    const cycleStreak = ((streak - 1) % 8) + 1; // 1..8
    const cycleRound = Math.floor((streak - 1) / 8) + 1;
    const isEightWeeksPhase = cycleStreak > 4;
    const targetWeeks = isEightWeeksPhase ? 8 : 4;
    const targetLabel = isEightWeeksPhase ? '8 أسابيع' : '4 أسابيع';
    const targetPoints = isEightWeeksPhase ? eightWeeksPoints : fourWeeksPoints;
    const remainingWeeks = targetWeeks - cycleStreak;

    return {
        streak,
        cycleStreak,
        targetWeeks,
        targetLabel,
        targetPoints,
        remainingWeeks,
        isEightWeeksPhase,
        cycleRound
    };
};

export const evaluateStreakAndGiftsOnAttendance = (student, newAttendance, consecutiveGiftEnabled, referenceDate = new Date()) => {
    const currentAttendance = student?.attendance || [];
    const currentGifts = student?.pendingGifts || 0;

    if (!consecutiveGiftEnabled) {
        return {
            newStreak: student?.attendanceStreak || 0,
            newGifts: currentGifts
        };
    }

    const currentStreak = calculateStreak(currentAttendance, referenceDate);
    const newStreak = calculateStreak(newAttendance, referenceDate);
    let newGifts = currentGifts;

    // إضافة هدية عند الوصول لمضاعف 4 جديد
    if (newStreak > currentStreak && newStreak > 0 && newStreak % 4 === 0) {
        newGifts = currentGifts + 1;
    }
    // حالة تعويضية: إذا حقق الطالب 4 أسابيع متتالية ولم تكن مسجلة له أي هدية سابقة ولم يستلمها
    else if (
        newStreak >= 4 &&
        newStreak % 4 === 0 &&
        currentGifts === 0 &&
        (student?.attendanceStreak || 0) < newStreak &&
        (student?.consecutiveGiftsClaimed || 0) < Math.floor(newStreak / 4)
    ) {
        newGifts = 1;
    }
    // خصم الهدية غير المستلمة عند إلغاء الأسبوع الرابع
    else if (newStreak < currentStreak && currentStreak > 0 && currentStreak % 4 === 0) {
        newGifts = Math.max(0, currentGifts - 1);
    }

    return { newStreak, newGifts };
};

// ── 5. الكود الأساسي للمرحلة ─────────────────────────────────────────────────
export const getBaseCodeForStage = (stage, existingStages = []) => {
    const stageNorm = stage ? normalizeArabic(stage) : '';

    if (stageNorm.includes('ابتدائي')) return 1001;
    if (stageNorm.includes('اعدادي')) return 2001;
    if (stageNorm.includes('ثانوي')) return 3001;

    const standardNorms = ['ابتدائي', 'اعدادي', 'ثانوي'].map(normalizeArabic);
    const uniqueCustomStages = [];

    existingStages.forEach(s => {
        const sNorm = normalizeArabic(s);
        if (sNorm && !standardNorms.includes(sNorm) && !uniqueCustomStages.includes(sNorm)) {
            uniqueCustomStages.push(sNorm);
        }
    });

    let idx = uniqueCustomStages.indexOf(stageNorm);
    if (idx === -1) idx = uniqueCustomStages.length;

    return 4001 + (idx * 1000);
};

// ── 6. تحويل اسم الفصل لـ ID آمن في Firestore ────────────────────────────────
export const getSafeClassId = (className) => {
    if (!className) return '';
    return className.replace(/\//g, '-');
};

// ── 7. تصفية المخدومين حسب صلاحيات الخادم ─────────────────────────────────────
export const filterStudentsForServant = (list, servantData) => {
    if (!Array.isArray(list)) return [];
    if (!servantData) return list;

    // 1. أمين عام أو خادم عام أو أدمن يرى جميع المخدومين
    const roleNorm = servantData.role ? normalizeArabic(servantData.role) : '';
    if (
        servantData.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
        servantData.isGeneralAdmin === true ||
        roleNorm === 'امين عام' ||
        roleNorm === 'خادم عام' ||
        roleNorm === 'عام' ||
        roleNorm === 'admin'
    ) {
        return list;
    }

    const parseField = (field) => {
        if (!field) return [];
        if (Array.isArray(field)) return field;
        if (typeof field === 'string') {
            try {
                const parsed = JSON.parse(field);
                if (Array.isArray(parsed)) return parsed;
            } catch {}
            if (field.includes(',')) return field.split(',').map(s => s.trim());
            return [field];
        }
        return [field];
    };

    // 2. أمين مرحلة
    if (roleNorm.includes('مرحله')) {
        const managed = parseField(servantData.managedClasses);
        if (managed.length > 0) {
            const normManaged = managed.map(normalizeArabic);
            return list.filter(s => normManaged.includes(normalizeArabic(s.assignedClass)));
        }

        const stages = [];
        if (Array.isArray(servantData.assignedStages) && servantData.assignedStages.length > 0) {
            stages.push(...servantData.assignedStages);
        } else {
            const rawStage = servantData.assignedStage || servantData.grade || '';
            if (rawStage) stages.push(rawStage);
        }

        if (stages.length > 0) {
            const normStages = stages.map(normalizeArabic);
            return list.filter(s => normStages.includes(normalizeArabic(s.schoolGrade)));
        }
    }

    // 3. خادم فصل / خادمة
    const myClasses = [
        ...parseField(servantData.myClasses),
        ...parseField(servantData.managedClasses),
        ...parseField(servantData.assignedClasses),
        ...(servantData.assignedClass ? [servantData.assignedClass] : []),
        ...(servantData.assignment ? [servantData.assignment] : [])
    ].filter(Boolean);

    if (myClasses.length > 0) {
        const normMyClasses = myClasses.map(normalizeArabic);
        return list.filter(s => normMyClasses.includes(normalizeArabic(s.assignedClass)));
    }

    const stage = servantData.assignedStage || servantData.grade || '';
    if (stage) {
        const normStage = normalizeArabic(stage);
        return list.filter(s => normalizeArabic(s.schoolGrade || '') === normStage);
    }

    return list;
};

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

// ── 4. حساب streak المواظبة ──────────────────────────────────────────────────
export const calculateStreak = (dates) => {
    if (!dates || dates.length === 0) return 0;

    const sortedDates = [...dates]
        .map(d => {
            const dt = new Date(d);
            dt.setHours(0, 0, 0, 0);
            return dt;
        })
        .sort((a, b) => b - a);

    let streak = 0;
    let current = sortedDates[0];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const diffDays = Math.round((today - current) / (1000 * 60 * 60 * 24));
    if (diffDays > 8) return 0;

    streak = 1;
    for (let i = 1; i < sortedDates.length; i++) {
        const prev = sortedDates[i];
        const diff = Math.round((current - prev) / (1000 * 60 * 60 * 24));
        if (diff >= 6 && diff <= 8) {
            streak++;
            current = prev;
        } else if (diff < 6) {
            continue;
        } else {
            break;
        }
    }

    return streak;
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
    if (!servantData || !Array.isArray(list)) return [];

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

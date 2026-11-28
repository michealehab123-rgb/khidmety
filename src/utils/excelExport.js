import * as XLSX from 'xlsx';

const sanitizeSheetName = (name) => {
    const cleaned = String(name || 'الكشف')
        .replace(/[:\\/?*[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 31)
        .trim();
    return cleaned || 'الكشف';
};

const sanitizeFileName = (name) => {
    const cleaned = String(name || 'export')
        .replace(/\.xlsx$/i, '')
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim();
    return cleaned || 'export';
};

const getLocalDateStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Generic Excel export helper configured for RTL Arabic sheets.
 * Supports both:
 *  - exportToExcelGeneric(headers, rows, sheetName, fileName)
 *  - exportToExcelGeneric(arrayOfObjects, fileName, sheetName)
 * @param {string[]|Object[]} headers Array of header labels or array of row objects
 * @param {any[][]|string} rows Array of row arrays or fileName when headers is an object array
 * @param {string} sheetName Name of the sheet tab
 * @param {string} fileName Name of the downloaded file (without extension)
 */
export const exportToExcelGeneric = (headers, rows, sheetName = 'الكشف', fileName = 'export') => {
    let resolvedHeaders;
    let resolvedRows;
    let resolvedSheetName = sheetName;
    let resolvedFileName = fileName;

    const isObjectArrayMode =
        Array.isArray(headers) &&
        (!Array.isArray(rows) ||
            (headers.length > 0 && typeof headers[0] === 'object' && headers[0] !== null && !Array.isArray(headers[0])));

    if (isObjectArrayMode) {
        const objects = headers;
        resolvedHeaders = objects.length > 0 && objects[0] && typeof objects[0] === 'object'
            ? Object.keys(objects[0])
            : [];
        resolvedRows = objects.map((obj) =>
            resolvedHeaders.map((k) => (obj && obj[k] !== undefined && obj[k] !== null ? obj[k] : ''))
        );
        resolvedFileName = typeof rows === 'string' && rows.trim() ? rows : fileName;
        resolvedSheetName =
            typeof sheetName === 'string' && sheetName.trim() && sheetName !== 'الكشف'
                ? sheetName
                : (typeof rows === 'string' && rows.trim() ? rows : 'الكشف');
    } else {
        resolvedHeaders = Array.isArray(headers) ? headers : [];
        resolvedRows = Array.isArray(rows) ? rows : [];
    }

    const safeSheetName = sanitizeSheetName(resolvedSheetName);
    const safeFileName = sanitizeFileName(resolvedFileName);

    // Convert array of arrays to sheet
    const wsData = [resolvedHeaders, ...resolvedRows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    // Set sheet view to Right-To-Left (RTL) for Arabic language
    if (!ws['!views']) ws['!views'] = [];
    ws['!views'].push({ RTL: true });

    // Auto-fit column widths based on longest value in each column
    const colWidths = resolvedHeaders.map((header, colIdx) => {
        let maxLen = header ? header.toString().length : 8;
        resolvedRows.forEach(row => {
            if (!Array.isArray(row)) return;
            const cellVal = row[colIdx];
            if (cellVal !== undefined && cellVal !== null) {
                const len = cellVal.toString().length;
                if (len > maxLen) maxLen = len;
            }
        });
        // Limit width between 8 and 50 characters, add a padding of 4
        return { wch: Math.min(Math.max(maxLen + 4, 8), 50) };
    });
    ws['!cols'] = colWidths;

    // Create workbook and append the worksheet
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

    // Download the file
    XLSX.writeFile(wb, `${safeFileName}.xlsx`);
};

/**
 * Exports children list (directory) to Excel.
 */
export const exportStudentsToExcel = (students = [], className = 'الكل') => {
    const safeStudents = Array.isArray(students) ? students : [];
    const headers = [
        'م',
        'كود المخدوم',
        'اسم المخدوم',
        'المرحلة',
        'الفصل',
        'أرقام التليفون',
        'أرقام أولياء الأمور',
        'العناوين',
        'أعياد الميلاد',
        'عدد الصفات',
        'اعتراف هذا الشهر',
        'حضور القداس',
        'حضور الخدمة'
    ];

    const today = new Date();
    const monthKey = `${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;

    const rows = safeStudents.map((s, idx) => {
        const hasConfessed = s.confessions?.[monthKey]?.status === true;

        const parentItems = [];
        const seenPhones = new Set();
        if (Array.isArray(s.parentsContacts)) {
            s.parentsContacts.forEach(c => {
                const ph = c?.phone ? String(c.phone).trim() : '';
                if (ph && !seenPhones.has(ph)) {
                    seenPhones.add(ph);
                    const rel = c.relation === 'father' ? 'الأب' : c.relation === 'mother' ? 'الأم' : 'ولي أمر';
                    const customName = c.name && !['أب', 'الأب', 'الاب', 'أم', 'الأم', 'الام', 'ولي أمر', 'غيره'].includes(c.name.trim()) ? ` (${c.name.trim()})` : '';
                    parentItems.push(`${rel}${customName}: ${ph}`);
                }
            });
        }
        if (s.fatherPhone && String(s.fatherPhone).trim() && !seenPhones.has(String(s.fatherPhone).trim())) {
            const ph = String(s.fatherPhone).trim();
            seenPhones.add(ph);
            parentItems.push(`الأب: ${ph}`);
        }
        if (s.motherPhone && String(s.motherPhone).trim() && !seenPhones.has(String(s.motherPhone).trim())) {
            const ph = String(s.motherPhone).trim();
            seenPhones.add(ph);
            parentItems.push(`الأم: ${ph}`);
        }
        if (s.parentPhone && String(s.parentPhone).trim() && !seenPhones.has(String(s.parentPhone).trim())) {
            const ph = String(s.parentPhone).trim();
            seenPhones.add(ph);
            parentItems.push(`ولي أمر: ${ph}`);
        }

        return [
            idx + 1,
            s.code || '',
            s.name || '',
            s.schoolGrade || s.assignedStage || '',
            s.assignedClass || '',
            s.phones && s.phones.filter(Boolean).length > 0 ? s.phones.filter(Boolean).join('، ') : (s.phone || ''),
            parentItems.join(' ، '),
            s.addresses && s.addresses.filter(Boolean).length > 0 ? s.addresses.filter(Boolean).join('، ') : (s.address || ''),
            s.birthDate || '',
            s.points || 0,
            hasConfessed ? 'اعترف ✅' : 'لم يعترف ❌',
            Array.isArray(s.liturgyAttendance) ? s.liturgyAttendance.length : 0,
            Array.isArray(s.attendance) ? s.attendance.length : 0
        ];
    });

    const filePrefix = className === 'الكل' ? 'كشف_المخدومين_الكل' : `كشف_مخدومين_فصل_${className}`;
    exportToExcelGeneric(headers, rows, 'قائمة المخدومين', `${filePrefix}_${getLocalDateStr()}`);
};

/**
 * Exports attendance records to Excel.
 */
export const exportAttendanceToExcel = (students = [], className = 'الكل', dateStr = '') => {
    const safeStudents = Array.isArray(students) ? students : [];
    const cleanDate = String(dateStr || '').trim();
    const headers = [
        'م',
        'كود التعريف',
        'اسم المخدوم',
        'المرحلة',
        'الفصل',
        'حضور الخدمة',
        'حضور القداس',
        'رقم التليفون'
    ];

    const rows = safeStudents.map((s, idx) => {
        // Check if student attended today based on date string
        const attendedToday = Boolean(cleanDate) && Array.isArray(s.attendance) && s.attendance.some(d => typeof d === 'string' && d.startsWith(cleanDate));
        const attendedLiturgyToday = Boolean(cleanDate) && Array.isArray(s.liturgyAttendance) && s.liturgyAttendance.some(d => typeof d === 'string' && d.startsWith(cleanDate));

        return [
            idx + 1,
            s.code || '',
            s.name || '',
            s.schoolGrade || s.assignedStage || '',
            s.assignedClass || '',
            attendedToday ? 'حاضر ✅' : 'غائب ❌',
            attendedLiturgyToday ? 'حاضر ✅' : 'غائب ❌',
            s.phones && s.phones.filter(Boolean).length > 0 ? s.phones.filter(Boolean).join('، ') : (s.phone || '')
        ];
    });

    const filePrefix = className === 'الكل' ? 'كشف_حضور_الكل' : `كشف_حضور_فصل_${className}`;
    exportToExcelGeneric(headers, rows, 'كشف حضور وغياب', `${filePrefix}_${cleanDate || getLocalDateStr()}`);
};

/**
 * Exports class servants list to Excel.
 */
export const exportServantsToExcel = (servants = [], className = 'الكل') => {
    const safeServants = Array.isArray(servants) ? servants : [];
    const headers = [
        'م',
        'الاسم',
        'المسؤولية / الدور',
        'رقم الموبايل',
        'المرحلة',
        'الفصول المسؤول عنها',
        'حالة الحساب'
    ];

    const rows = safeServants.map((s, idx) => [
        idx + 1,
        s.name || '',
        s.role || 'خادم',
        s.phone || '',
        s.assignedStage || '',
        Array.isArray(s.myClasses) ? s.myClasses.join('، ') : (s.assignedClass || ''),
        s.isActive !== false ? 'نشط' : 'غير نشط'
    ]);

    const filePrefix = className === 'الكل' ? 'كشف_خدام_الكل' : `كشف_خدام_فصل_${className}`;
    exportToExcelGeneric(headers, rows, 'قائمة خدام مدارس الأحد', `${filePrefix}_${getLocalDateStr()}`);
};

/**
 * Downloads the Excel import template for bulk students addition.
 */
export const downloadExcelTemplate = () => {
    const headers = ['الاسم', 'السن', 'المنطقة', 'العنوان بالتفصيل', 'رقم الهاتف', 'تاريخ الميلاد'];
    const sampleRows = [
        ['ميشيل إيهاب', '15', 'شبرا', '12 ش شبرا، الدور الرابع، شقة 8', '01234567890 / 01122334455', '2011/05/14']
    ];
    exportToExcelGeneric(headers, sampleRows, 'نموذج الاستيراد', 'نموذج_استيراد_المخدومين');
};

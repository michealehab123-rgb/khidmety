import { getSafeClassId, normalizeArabic } from './dashboardHelpers.js';

export { getSafeClassId };

export const getStudentStage = (studentData) => {
    if (!studentData) return '';
    const rawStage = studentData.stage || studentData.assignedStage || '';
    const grade = studentData.schoolGrade || studentData.assignedClass || '';
    const candidate = rawStage || grade;
    const norm = normalizeArabic(candidate);

    if (
        norm.includes('ابتدائي') ||
        norm.includes('حضانه') ||
        norm.includes('ملائكه')
    ) return 'ابتدائي';
    if (norm.includes('اعدادي')) return 'اعدادي';
    if (norm.includes('ثانوي')) return 'ثانوي';

    if (rawStage && String(rawStage).trim()) return String(rawStage).trim();
    return '';
};

export const isStoreVisibleForStudent = (student, storeConfigs = []) => {
    if (!student) return true;
    const configs = Array.isArray(storeConfigs) ? storeConfigs : [];

    // 1. Class override
    const classId = getSafeClassId(student.assignedClass || student.schoolGrade);
    if (classId) {
        const classConfig = configs.find(c => c.id === classId);
        if (classConfig && classConfig.storeVisible !== undefined) {
            return classConfig.storeVisible;
        }
    }

    // 2. Stage override
    const studentStage = getStudentStage(student);
    if (studentStage) {
        const stageConfig = configs.find(c => c.id === `stage-${studentStage}`);
        if (stageConfig && stageConfig.storeVisible !== undefined) {
            return stageConfig.storeVisible;
        }
    }

    // 3. Global config
    const globalConfig = configs.find(c => c.id === 'global');
    if (globalConfig && globalConfig.storeVisible !== undefined) {
        return globalConfig.storeVisible;
    }

    return true;
};

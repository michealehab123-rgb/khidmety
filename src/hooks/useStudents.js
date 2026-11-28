/**
 * useStudents.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Custom Hook لجلب بيانات المخدومين من Firestore مع الكاشينج الذكي.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { db, collection, getDocs } from '../firebase';
import { normalizeArabic, filterStudentsForServant } from '../utils/dashboardHelpers';

export const STUDENTS_QUERY_KEY = 'students';

async function fetchStudents({ isGeneralAdmin, myStage, servant }) {
    const snapshot = await getDocs(collection(db, 'students'));
    const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));

    // 1. الأدمن العام يرى جميع المخدومين دون أي حجب
    if (isGeneralAdmin) return list;

    // 2. إذا كان الحساب خاص بخادم، نطبق قواعد التصفية الذكية
    if (servant) {
        return filterStudentsForServant(list, servant);
    }

    // 3. إذا تم تحديد مرحلة معينة
    if (myStage && myStage !== 'الكل') {
        return list.filter(s => normalizeArabic(s.schoolGrade || '') === normalizeArabic(myStage));
    }

    return list;
}

export function useStudents({ isGeneralAdmin, myStage, servant, enabled = true }) {
    const queryClient = useQueryClient();

    const queryKey = [
        STUDENTS_QUERY_KEY,
        servant
            ? {
                  servantId: servant.id,
                  role: servant.role,
                  stage: servant.assignedStage,
                  stages: servant.assignedStages,
                  classes: servant.assignedClass,
                  myClasses: servant.myClasses,
                  managedClasses: servant.managedClasses,
              }
            : { isGeneralAdmin, myStage }
    ];

    const query = useQuery({
        queryKey,
        queryFn: () => fetchStudents({ isGeneralAdmin, myStage, servant }),
        enabled: enabled !== false,
        placeholderData: (previousData) => previousData,
    });

    const setStudents = (updater) => {
        queryClient.setQueryData(queryKey, (oldData = []) => {
            if (typeof updater === 'function') {
                return updater(oldData);
            }
            return updater;
        });
    };

    const invalidateStudents = async () => {
        await queryClient.invalidateQueries({
            queryKey: [STUDENTS_QUERY_KEY],
        });
    };

    const updateStudentInCache = (studentId, updater) => {
        setStudents((oldData = []) => oldData.map(s => s.id === studentId ? updater(s) : s));
    };

    return {
        students: query.data || [],
        setStudents,
        isLoading: query.isLoading,
        isFetching: query.isFetching,
        isError: query.isError,
        error: query.error,
        invalidateStudents,
        updateStudentInCache,
    };
}

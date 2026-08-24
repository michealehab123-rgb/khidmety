/**
 * useServants.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Custom Hook لجلب بيانات الخدام من Firestore مع الكاشينج الذكي.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeArabic } from '../utils/dashboardHelpers';

export const SERVANTS_QUERY_KEY = 'servants';

async function fetchServants({ isGeneralAdmin, myStage }) {
    const snapshot = await getDocs(collection(db, 'servants'));
    const list = snapshot.docs.map(docSnap => {
        const data = docSnap.data();
        const sanitizedName = typeof data.name === 'object' ? data.name?.name : data.name;
        return { id: docSnap.id, ...data, name: sanitizedName || '' };
    });

    const approvedList = list.filter(
        s => s.status !== 'pending' && s.status !== 'rejected' && s.status !== 'deleted'
    );

    if (isGeneralAdmin || !myStage || myStage === 'الكل') return approvedList;

    return approvedList.filter(
        s => normalizeArabic(s.assignedStage || s.grade || '') === normalizeArabic(myStage || '')
    );
}

export function useServants({ isGeneralAdmin, myStage, enabled = true }) {
    const queryClient = useQueryClient();

    const queryKey = [SERVANTS_QUERY_KEY, { isGeneralAdmin, myStage }];

    const query = useQuery({
        queryKey,
        queryFn: () => fetchServants({ isGeneralAdmin, myStage }),
        enabled: enabled !== false,
        placeholderData: (previousData) => previousData,
    });

    const setServants = (updater) => {
        queryClient.setQueryData(queryKey, (oldData = []) => {
            if (typeof updater === 'function') {
                return updater(oldData);
            }
            return updater;
        });
    };

    const invalidateServants = async () => {
        await queryClient.invalidateQueries({
            queryKey: [SERVANTS_QUERY_KEY],
        });
    };

    return {
        servants: query.data || [],
        setServants,
        isLoading: query.isLoading,
        isFetching: query.isFetching,
        isError: query.isError,
        error: query.error,
        invalidateServants,
    };
}

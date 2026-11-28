/**
 * offlineQueue.js
 * ─────────────────────────────────────────────────────────────────────────────
 * محرك المزامنة الشامل عند عودة الإنترنت (Universal Auto-Sync Engine)
 * • إدارة طوابير IndexedDB لجميع العمليات (الصور، الحضور والغياب، القداس، والافتقاد)
 * • مزامنة تلقائية فورية بمجرد استشعار عودة الإنترنت (عبر Capacitor Network + Web Online Event)
 * • دعم الزر اليدوي للتحديث وتنبيهات الحالة
 */

import { doc, updateDoc, getDoc, setDoc, writeBatch, collection, db, runTransaction, deleteField, query, where, getDocs, arrayUnion, increment } from '../firebase';
import { Network } from '@capacitor/network';
import { queryClient } from '../lib/queryClient';
import { calculateStreak, evaluateStreakAndGiftsOnAttendance } from '../utils/dashboardHelpers';

const DB_NAME = 'SundaySchoolOfflineQueueDB';
const DB_VERSION = 3;

// Object Stores
const STORE_IMAGES = 'pending_image_uploads';
const STORE_VISITATIONS = 'pending_visitations';
const STORE_ATTENDANCE = 'pending_attendance';

const IMGBB_API_KEY = '5b981ef8e6073a4244e0fd1a51cf5876';

function openDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB is not supported'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_IMAGES)) {
                db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_VISITATIONS)) {
                db.createObjectStore(STORE_VISITATIONS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_ATTENDANCE)) {
                db.createObjectStore(STORE_ATTENDANCE, { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
    });
}

// ── Queue Subscription / Event Listener Mechanism ──────────────────────────
const queueListeners = new Set();
let isProcessing = false;
let pendingRetry = false;

export async function getTotalPendingCount() {
    try {
        const db = await openDB();
        const counts = await Promise.all([
            getStoreCount(db, STORE_IMAGES),
            getStoreCount(db, STORE_VISITATIONS),
            getStoreCount(db, STORE_ATTENDANCE)
        ]);
        return counts.reduce((a, b) => a + b, 0);
    } catch {
        return 0;
    }
}

function getStoreCount(db, storeName) {
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.count();
            req.onsuccess = () => resolve(req.result || 0);
            req.onerror = () => resolve(0);
        } catch {
            resolve(0);
        }
    });
}

async function notifyQueueListeners() {
    try {
        const count = await getTotalPendingCount();
        const state = { isProcessing, count };
        queueListeners.forEach(cb => {
            try { cb(state); } catch (e) { console.error('Queue listener error:', e); }
        });
    } catch (err) {
        console.error('Error notifying queue listeners:', err);
    }
}

export function subscribeOfflineQueue(callback) {
    if (typeof callback !== 'function') return () => {};
    queueListeners.add(callback);
    getTotalPendingCount().then(count => {
        try {
            callback({ isProcessing, count });
        } catch (e) {
            console.error('Initial queue callback error:', e);
        }
    });
    return () => {
        queueListeners.delete(callback);
    };
}

// ── 1. Image Tasks Operations ───────────────────────────────────────────────

export function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

export function createThumbnailDataURL(file, maxWidth = 800, maxHeight = 800, quality = 0.85) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    let width = img.width;
                    let height = img.height;

                    if (width > height) {
                        if (width > maxWidth) {
                            height = Math.round((height * maxWidth) / width);
                            width = maxWidth;
                        }
                    } else {
                        if (height > maxHeight) {
                            width = Math.round((width * maxHeight) / height);
                            height = maxHeight;
                        }
                    }

                    canvas.width = width;
                    canvas.height = height;

                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);

                    const thumbDataUrl = canvas.toDataURL('image/jpeg', quality);
                    resolve(thumbDataUrl);
                } catch (err) {
                    console.warn('Thumbnail generation failed, using raw dataUrl fallback:', err);
                    resolve(e.target.result);
                }
            };
            img.onerror = () => resolve(e.target.result);
            img.src = e.target.result;
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
    });
}

export function dataURLtoBlob(dataurl) {
    const arr = dataurl.split(',');
    const mimeMatch = arr[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
}

export async function addPendingImageTask({ productId, file, tempUrlIndex }) {
    try {
        const db = await openDB();
        const dataUrl = await fileToDataURL(file);
        const task = {
            id: `img_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            productId,
            fileDataUrl: dataUrl,
            fileName: file.name || 'product_image.jpg',
            fileType: file.type || 'image/jpeg',
            tempUrlIndex,
            createdAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_IMAGES, 'readwrite');
            const store = tx.objectStore(STORE_IMAGES);
            const req = store.put(task);
            req.onsuccess = () => resolve(task);
            req.onerror = (e) => reject(e.target.error);
        });

        notifyQueueListeners();
        return task;
    } catch (err) {
        console.error('Error adding pending image task:', err);
        return null;
    }
}

// ── 2. Visitation Tasks Operations ──────────────────────────────────────────

export async function addPendingVisitationTask({ studentId, updates, type = 'visitation' }) {
    try {
        const db = await openDB();
        const task = {
            id: `vis_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            studentId,
            updates,
            type,
            createdAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_VISITATIONS, 'readwrite');
            const store = tx.objectStore(STORE_VISITATIONS);
            const req = store.put(task);
            req.onsuccess = () => resolve(task);
            req.onerror = (e) => reject(e.target.error);
        });

        notifyQueueListeners();
        return task;
    } catch (err) {
        console.error('Error adding pending visitation task:', err);
        return null;
    }
}

/**
 * cancelOrUndoVisitationTask
 * ──────────────────────────────────────────────────────────────────────────
 * Called when the user undoes a visitation while offline.
 *
 * Strategy:
 *  1. Look for a pending "add" task in our custom queue for this student+field.
 *     → If found: delete it from the queue (net result = nothing ever happened on server).
 *  2. If NOT found (record already synced to server):
 *     → Add a special "undo" task with __deleteField marker.
 *     → processOfflineQueue will convert it to deleteField() when syncing.
 *
 * This prevents the race condition where:
 *   - Custom queue re-adds the visitation AFTER Firebase's own offline cache deleted it.
 */
export async function cancelOrUndoVisitationTask({ studentId, fieldKey }) {
    try {
        const dbInstance = await openDB();
        const tasks = await getAllFromStore(dbInstance, STORE_VISITATIONS);

        // Look for a pending task that writes to the same field
        for (const task of tasks) {
            if (task.studentId !== studentId) continue;
            const touchesSameField = Object.keys(task.updates || {}).some(k => k === fieldKey);
            if (touchesSameField) {
                // Cancel the pending add — net result: server stays unchanged ✅
                await deleteFromStore(dbInstance, STORE_VISITATIONS, task.id);
                console.log(`[OfflineQueue] Cancelled pending visitation for ${studentId} (field: ${fieldKey})`);
                notifyQueueListeners();
                return;
            }
        }

        // No pending task found → record already synced → queue a delete task
        const undoTask = {
            id: `vis_undo_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            studentId,
            updates: { [fieldKey]: { __deleteField: true } }, // sentinel for deleteField()
            type: 'undo_visitation',
            createdAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = dbInstance.transaction(STORE_VISITATIONS, 'readwrite');
            const store = tx.objectStore(STORE_VISITATIONS);
            const req = store.put(undoTask);
            req.onsuccess = () => resolve();
            req.onerror = (e) => reject(e.target.error);
        });

        console.log(`[OfflineQueue] Queued undo-visitation for ${studentId} (field: ${fieldKey})`);
        notifyQueueListeners();
    } catch (err) {
        console.error('Error in cancelOrUndoVisitationTask:', err);
    }
}

// ── 3. Attendance & Points Tasks Operations ──────────────────────────────────

export async function addPendingAttendanceTask({ studentId, dateStr, points = 0, attendedLiturgy = false, servantName = '', details = {} }) {
    try {
        const db = await openDB();
        const taskId = `att_${studentId}_${dateStr}`;
        const existingTasks = await getAllFromStore(db, STORE_ATTENDANCE);
        const existingTask = existingTasks.find(t => t.id === taskId || (t.studentId === studentId && t.dateStr === dateStr));

        const task = {
            id: taskId,
            studentId,
            dateStr,
            points: existingTask ? Math.max(existingTask.points || 0, points) : points,
            attendedLiturgy: attendedLiturgy || (existingTask?.attendedLiturgy ?? false),
            servantName: servantName || existingTask?.servantName || '',
            details: { ...(existingTask?.details || {}), ...details },
            createdAt: existingTask?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_ATTENDANCE, 'readwrite');
            const store = tx.objectStore(STORE_ATTENDANCE);
            // Delete old random ID task if it had a different key
            if (existingTask && existingTask.id !== taskId) {
                store.delete(existingTask.id);
            }
            const req = store.put(task);
            req.onsuccess = () => resolve(task);
            req.onerror = (e) => reject(e.target.error);
        });

        notifyQueueListeners();
        return task;
    } catch (err) {
        console.error('Error adding pending attendance task:', err);
        return null;
    }
}

// ── Helper Generic Get/Delete ───────────────────────────────────────────────

function getAllFromStore(db, storeName) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = (e) => reject(e.target.error);
    });
}

function deleteFromStore(db, storeName, id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
    });
}

/**
 * Robust timestamp extraction helper
 * Handles Firestore Timestamps (.toDate()/.toMillis()), plain {seconds, nanoseconds}, Dates, ISO strings, and numbers
 */
export function getTimestampMs(val) {
    if (!val) return 0;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    if (typeof val.seconds === 'number') return val.seconds * 1000 + (val.nanoseconds ? Math.floor(val.nanoseconds / 1000000) : 0);
    if (val._seconds !== undefined) return val._seconds * 1000;
    if (val instanceof Date) return val.getTime();
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
        const parsed = new Date(val).getTime();
        return isNaN(parsed) ? 0 : parsed;
    }
    const parsed = new Date(val).getTime();
    return isNaN(parsed) ? 0 : parsed;
}

// ── Process All Queues (Universal Processor) ────────────────────────────────

export async function processOfflineQueue() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    if (isProcessing) {
        pendingRetry = true;
        return;
    }

    isProcessing = true;
    pendingRetry = false;
    notifyQueueListeners();

    try {
        const dbInstance = await openDB();

        // ── A. Process Pending Visitations ──────────────────────────────────
        const visitationTasks = await getAllFromStore(dbInstance, STORE_VISITATIONS);
        if (visitationTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${visitationTasks.length} pending visitation(s)...`);
            for (const task of visitationTasks) {
                try {
                    const stRef = doc(db, 'students', task.studentId);

                    // Resolve __deleteField markers → actual Firestore deleteField() sentinels
                    const resolvedUpdates = {};
                    for (const [key, value] of Object.entries(task.updates || {})) {
                        if (value && typeof value === 'object' && value.__deleteField === true) {
                            resolvedUpdates[key] = deleteField();
                        } else {
                            resolvedUpdates[key] = value;
                        }
                    }

                    await updateDoc(stRef, resolvedUpdates);
                    await deleteFromStore(dbInstance, STORE_VISITATIONS, task.id);
                    console.log(`✅ [AutoSync] Visitation synced for student: ${task.studentId} (type: ${task.type || 'visitation'})`);
                } catch (taskErr) {
                    console.error(`[AutoSync] Visitation task ${task.id} error:`, taskErr);
                }
            }
        }

        // ── B. Process Pending Attendance ───────────────────────────────────
        const rawAttendanceTasks = await getAllFromStore(dbInstance, STORE_ATTENDANCE);
        if (rawAttendanceTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${rawAttendanceTasks.length} pending attendance record(s)...`);

            // 1. In-memory deduplication & grouping by studentId + dateStr
            const groupedTasksMap = new Map();
            for (const task of rawAttendanceTasks) {
                const groupKey = `${task.studentId}_${task.dateStr}`;
                if (!groupedTasksMap.has(groupKey)) {
                    groupedTasksMap.set(groupKey, {
                        ...task,
                        allIds: [task.id]
                    });
                } else {
                    const existing = groupedTasksMap.get(groupKey);
                    existing.allIds.push(task.id);
                    existing.points = Math.max(existing.points || 0, task.points || 0);
                    existing.attendedLiturgy = existing.attendedLiturgy || task.attendedLiturgy;

                    const existingTime = getTimestampMs(existing.createdAt);
                    const taskTime = getTimestampMs(task.createdAt);
                    if (taskTime > 0 && (existingTime === 0 || taskTime < existingTime)) {
                        if (task.servantName) existing.servantName = task.servantName;
                        existing.createdAt = task.createdAt;
                    } else if (!existing.servantName && task.servantName) {
                        existing.servantName = task.servantName;
                    }
                    existing.details = { ...(existing.details || {}), ...(task.details || {}) };
                }
            }

            // ── Helper: sync single attendance task with retry ───────────────
                const syncSingleAttendanceTask = async (task, retryCount = 0) => {
                    const MAX_RETRIES = 4;
                    const studentRef = doc(db, 'students', task.studentId);
                    const dailyAttRef = doc(db, 'attendance', `${task.studentId}_${task.dateStr}`);
                    const defaultHistDocId = `att_points_${task.studentId}_${task.dateStr}`;
                    const finalServantName = task.servantName || task.details?.servantName || 'الخادم';
                    const taskTimeMs = getTimestampMs(task.createdAt) || Date.now();
                    const taskRecordedAt = new Date(taskTimeMs);
                    const pointsToGrant = Math.max(0, Number(task.points) || 0);

                    try {
                        // Step 1: Check if already attended (read-only, outside transaction)
                        const [dailyAttSnap, studentSnap] = await Promise.all([
                            getDoc(dailyAttRef),
                            getDoc(studentRef)
                        ]);

                        if (!studentSnap.exists()) {
                            console.warn(`[AutoSync] Student not found: ${task.studentId}`);
                            return true; // Consider done (student doesn't exist)
                        }

                        const existingDailyData = dailyAttSnap.exists() ? dailyAttSnap.data() : null;
                        const studentData = studentSnap.data();
                        const currentAttendanceArr = Array.isArray(studentData.attendance) ? studentData.attendance : [];
                        const isAlreadyInAttendanceArray = currentAttendanceArr.includes(task.dateStr);
                        const isAlreadyAttended = isAlreadyInAttendanceArray || dailyAttSnap.exists();

                        // Pre-fetch pointsHistory doc ID
                        let existingPointsHistoryDocId = existingDailyData?.pointsHistoryId || null;
                        if (!existingPointsHistoryDocId) {
                            try {
                                const q = query(
                                    collection(db, 'pointsHistory'),
                                    where('studentId', '==', task.studentId),
                                    where('attendanceDate', '==', task.dateStr)
                                );
                                const qSnap = await getDocs(q);
                                if (!qSnap.empty) existingPointsHistoryDocId = qSnap.docs[0].id;
                            } catch (e) {
                                console.warn('[AutoSync] pointsHistory pre-fetch warning:', e);
                            }
                        }
                        const targetHistDocId = existingPointsHistoryDocId || defaultHistDocId;
                        const targetHistRef = doc(db, 'pointsHistory', targetHistDocId);

                        // Determine actual points to add (deduplication)
                        let pointsToAdd = 0;
                        if (!isAlreadyAttended) {
                            pointsToAdd = pointsToGrant;
                        } else if (existingDailyData && (existingDailyData.pointsAdded === 0 || existingDailyData.pointsAdded === undefined) && pointsToGrant > 0) {
                            pointsToAdd = pointsToGrant;
                        } else {
                            console.log(`🛡️ [AutoSync] Duplicate attendance points prevented for ${task.studentId} on ${task.dateStr}.`);
                        }

                        // Determine if earlier record
                        let isEarlierRecord = false;
                        if (dailyAttSnap.exists()) {
                            const existingRecordedTimeMs = getTimestampMs(
                                existingDailyData.recordedAt || existingDailyData.createdAt ||
                                existingDailyData.updatedAt || existingDailyData.timestamp
                            );
                            if (taskTimeMs > 0 && (existingRecordedTimeMs === 0 || taskTimeMs < existingRecordedTimeMs)) {
                                isEarlierRecord = true;
                            }
                        }

                        // Liturgy check
                        const liturgyArr = Array.isArray(studentData.liturgyAttendance) ? studentData.liturgyAttendance : [];
                        const liturgyUpdated = task.attendedLiturgy && !liturgyArr.includes(task.dateStr);

                        // Step 2: Write atomically using arrayUnion + increment (no transaction conflicts!)
                        const batch = writeBatch(db);

                        // Student doc: use arrayUnion to safely add to attendance array
                        const studentUpdates = {};
                        if (!isAlreadyInAttendanceArray) {
                            studentUpdates.attendance = arrayUnion(task.dateStr);
                        }
                        if (liturgyUpdated) {
                            studentUpdates.liturgyAttendance = arrayUnion(task.dateStr);
                        }
                        if (pointsToAdd > 0) {
                            studentUpdates.points = increment(pointsToAdd);
                        }
                        // Streak/gifts (only if first attendance)
                        let isConsecutiveGiftActive = !!task.details?.consecutiveGiftEnabled;
                        if (!isConsecutiveGiftActive) {
                            try {
                                const cls = (studentData.assignedClass || studentData.class || task.details?.assignedClass || '').trim();
                                if (cls) {
                                    const safeCls = cls.replace(/\//g, '-');
                                    const cfgSnap = await getDoc(doc(db, 'attendance_config', safeCls));
                                    if (cfgSnap.exists() && cfgSnap.data()?.consecutiveGiftEnabled) {
                                        isConsecutiveGiftActive = true;
                                    } else {
                                        const rawCfgSnap = await getDoc(doc(db, 'attendance_config', cls));
                                        if (rawCfgSnap.exists() && rawCfgSnap.data()?.consecutiveGiftEnabled) {
                                            isConsecutiveGiftActive = true;
                                        }
                                    }
                                }
                            } catch (e) {
                                console.warn('[AutoSync] Error verifying attendance_config during sync:', e);
                            }
                        }

                        if (!isAlreadyAttended && isConsecutiveGiftActive) {
                            const { newStreak, newGifts } = evaluateStreakAndGiftsOnAttendance(
                                studentData,
                                [...currentAttendanceArr, task.dateStr],
                                true,
                                task.dateStr
                            );
                            studentUpdates.attendanceStreak = newStreak;
                            studentUpdates.pendingGifts = newGifts;
                        }
                        if (Object.keys(studentUpdates).length > 0) {
                            batch.update(studentRef, studentUpdates);
                        }

                        // Daily attendance doc
                        if (!dailyAttSnap.exists()) {
                            batch.set(dailyAttRef, {
                                studentId: task.studentId,
                                date: task.dateStr,
                                status: 'present',
                                pointsAdded: pointsToAdd,
                                attendedLiturgy: task.attendedLiturgy || false,
                                servantName: finalServantName,
                                lastUpdatedBy: finalServantName,
                                stage: task.details?.stage || studentData.schoolGrade || '',
                                class: task.details?.assignedClass || studentData.assignedClass || '',
                                recordedAt: taskRecordedAt,
                                createdAt: taskRecordedAt,
                                pointsHistoryId: targetHistDocId,
                                updatedAt: new Date()
                            }, { merge: true });
                        } else {
                            const dailyUpdates = {};
                            if (liturgyUpdated) dailyUpdates.attendedLiturgy = true;
                            if (pointsToAdd > 0 && (existingDailyData.pointsAdded === 0 || existingDailyData.pointsAdded === undefined)) {
                                dailyUpdates.pointsAdded = pointsToAdd;
                                dailyUpdates.pointsHistoryId = targetHistDocId;
                            }
                            if (isEarlierRecord) {
                                dailyUpdates.servantName = finalServantName;
                                dailyUpdates.lastUpdatedBy = finalServantName;
                                dailyUpdates.recordedAt = taskRecordedAt;
                                if (!existingDailyData?.pointsHistoryId) dailyUpdates.pointsHistoryId = targetHistDocId;
                            }
                            if (Object.keys(dailyUpdates).length > 0) {
                                dailyUpdates.updatedAt = new Date();
                                batch.set(dailyAttRef, dailyUpdates, { merge: true });
                            }
                        }

                        // Points history doc
                        if (pointsToAdd > 0) {
                            batch.set(targetHistRef, {
                                studentId: task.studentId,
                                amount: pointsToAdd,
                                points: pointsToAdd,
                                reason: `حضور أوفلاين تم مزامنته (+${pointsToAdd}) بواسطة (${finalServantName})`,
                                servantName: finalServantName,
                                attendanceDate: task.dateStr,
                                createdAt: taskRecordedAt,
                                syncedAt: new Date()
                            }, { merge: true });
                        } else if (isEarlierRecord) {
                            const histSnap = await getDoc(targetHistRef);
                            const prevAmount = histSnap.exists()
                                ? (histSnap.data().amount || histSnap.data().points || existingDailyData?.pointsAdded || 0)
                                : (existingDailyData?.pointsAdded || 10);
                            const resolvedPoints = (typeof task.points === 'number' && task.points > 0) ? task.points : prevAmount;
                            if (resolvedPoints !== prevAmount) {
                                batch.update(studentRef, { points: increment(resolvedPoints - prevAmount) });
                            }
                            batch.set(targetHistRef, {
                                studentId: task.studentId,
                                amount: resolvedPoints,
                                points: resolvedPoints,
                                servantName: finalServantName,
                                reason: `حضور أوفلاين تم مزامنته (+${resolvedPoints}) بواسطة (${finalServantName})`,
                                attendanceDate: task.dateStr,
                                createdAt: taskRecordedAt,
                                updatedAt: new Date()
                            }, { merge: true });
                        }

                        await batch.commit();
                        return true; // success
                    } catch (err) {
                        const isRetryable = err?.code === 'unavailable' ||
                            err?.code === 'resource-exhausted' ||
                            err?.code === 'deadline-exceeded' ||
                            err?.message?.includes('offline') ||
                            err?.message?.includes('UNAVAILABLE') ||
                            err?.message?.includes('RESOURCE_EXHAUSTED');

                        if (isRetryable && retryCount < MAX_RETRIES) {
                            const delayMs = Math.min(1000 * Math.pow(2, retryCount), 15000); // exp backoff: 1s, 2s, 4s, 8s
                            console.warn(`[AutoSync] Retrying task for ${task.studentId} in ${delayMs}ms (attempt ${retryCount + 1}/${MAX_RETRIES})... Error: ${err.code || err.message}`);
                            await new Promise(r => setTimeout(r, delayMs));
                            return syncSingleAttendanceTask(task, retryCount + 1);
                        }

                        console.error(`[AutoSync] Attendance task FAILED permanently for ${task.studentId}:`, err);
                        return false; // Keep in IndexedDB for next sync attempt
                    }
                };

            for (const task of groupedTasksMap.values()) {
                const success = await syncSingleAttendanceTask(task);
                if (success) {
                    // Remove all resolved task IDs from IndexedDB
                    for (const taskId of task.allIds) {
                        await deleteFromStore(dbInstance, STORE_ATTENDANCE, taskId);
                    }
                    console.log(`✅ [AutoSync] Attendance synced & resolved for student: ${task.studentId}`);
                } else {
                    console.warn(`⚠️ [AutoSync] Task for ${task.studentId} kept in queue for next retry.`);
                }
                // Small delay between tasks to avoid Firebase rate limiting
                await new Promise(r => setTimeout(r, 150));
            }
        }

        // ── C. Process Pending Store Images ─────────────────────────────────
        const imageTasks = await getAllFromStore(dbInstance, STORE_IMAGES);
        if (imageTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${imageTasks.length} offline image upload task(s)...`);
            for (const task of imageTasks) {
                try {
                    const blob = dataURLtoBlob(task.fileDataUrl);
                    const fd = new FormData();
                    fd.append('image', blob, task.fileName || 'image.jpg');

                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 60000);

                    const response = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`, {
                        method: 'POST',
                        body: fd,
                        signal: controller.signal
                    });
                    clearTimeout(timeoutId);
                    const resData = await response.json();

                    if (resData?.data?.url) {
                        const permanentUrl = resData.data.url;
                        const productRef = doc(db, 'products', task.productId);
                        const freshSnap = await getDoc(productRef);

                        if (freshSnap.exists()) {
                            const freshImages = [...(freshSnap.data().images || [])];
                            const thumbIdx = freshImages.findIndex(
                                img => typeof img === 'string' && img.startsWith('data:')
                            );
                            if (thumbIdx !== -1) {
                                freshImages[thumbIdx] = permanentUrl;
                            } else if (
                                typeof task.tempUrlIndex === 'number' &&
                                freshImages[task.tempUrlIndex] !== undefined
                            ) {
                                freshImages[task.tempUrlIndex] = permanentUrl;
                            } else {
                                freshImages.push(permanentUrl);
                            }

                            const stillHasPendingThumbs = freshImages.some(
                                img => typeof img === 'string' && img.startsWith('data:')
                            );

                            await updateDoc(productRef, {
                                images: freshImages,
                                pendingUpload: stillHasPendingThumbs,
                                recentlySyncedAt: stillHasPendingThumbs ? null : new Date().toISOString(),
                                updatedAt: new Date().toISOString()
                            });

                            console.log(`✅ [AutoSync] Uploaded & synced image for product=${task.productId}`);
                        }

                        await deleteFromStore(dbInstance, STORE_IMAGES, task.id);
                    } else {
                        console.error('[AutoSync] ImgBB upload error:', resData);
                    }
                } catch (taskErr) {
                    console.error(`[AutoSync] Image task ${task.id} failed:`, taskErr);
                }
            }
        }

        // Invalidate queries so UI reflects freshly synced data
        queryClient.invalidateQueries({ queryKey: ['students'] });
        queryClient.invalidateQueries({ queryKey: ['servants'] });
        queryClient.invalidateQueries({ queryKey: ['attendance'] });
        queryClient.invalidateQueries({ queryKey: ['pointsHistory'] });
    } catch (err) {
        console.error('[AutoSync] processOfflineQueue error:', err);
    } finally {
        isProcessing = false;
        notifyQueueListeners();
        if (pendingRetry) {
            pendingRetry = false;
            setTimeout(() => processOfflineQueue(), 500);
        }
    }
}

// ── Network Listeners & Auto-Sync Triggering ────────────────────────────────

export function initOfflineQueueListener() {
    if (typeof window === 'undefined') return () => {};

    const triggerSync = () => {
        console.log('🌐 [AutoSync] Network connection active! Triggering full auto-sync for all tasks...');
        processOfflineQueue();
    };

    // 1. Web online event listener
    window.addEventListener('online', triggerSync);

    // 2. Capacitor Network plugin listener (for native Android/iOS mobile)
    let capacitorNetworkHandle = null;
    try {
        if (Network && typeof Network.addListener === 'function') {
            Network.addListener('networkStatusChange', (status) => {
                if (status && status.connected) {
                    console.log('📱 [AutoSync] Capacitor network changed to connected!');
                    triggerSync();
                }
            }).then((handle) => {
                capacitorNetworkHandle = handle;
            }).catch(() => {});
        }
    } catch (e) {
        console.warn('Capacitor Network listener not available in web context:', e);
    }

    // 3. Trigger immediate check if online on initialization
    if (navigator.onLine) {
        processOfflineQueue();
    }

    // 4. Periodic heartbeat check every 30 seconds
    const interval = setInterval(() => {
        if (navigator.onLine) {
            processOfflineQueue();
        }
    }, 30 * 1000);

    return () => {
        window.removeEventListener('online', triggerSync);
        if (capacitorNetworkHandle && typeof capacitorNetworkHandle.remove === 'function') {
            try {
                capacitorNetworkHandle.remove();
            } catch {}
        }
        clearInterval(interval);
    };
}

/**
 * offlineQueue.js
 * ─────────────────────────────────────────────────────────────────────────────
 * محرك المزامنة الشامل عند عودة الإنترنت (Universal Auto-Sync Engine)
 * • إدارة طوابير IndexedDB لجميع العمليات (الصور، الحضور والغياب، القداس، والافتقاد)
 * • مزامنة تلقائية فورية بمجرد استشعار عودة الإنترنت (عبر Capacitor Network + Web Online Event)
 * • دعم الزر اليدوي للتحديث وتنبيهات الحالة
 */

import { doc, updateDoc, getDoc, collection, runTransaction, db } from '../firebase';
import { Network } from '@capacitor/network';
import { queryClient } from '../lib/queryClient';

const DB_NAME = 'SundaySchoolOfflineQueueDB';
const DB_VERSION = 3;

// Object Stores
const STORE_IMAGES = 'pending_image_uploads';
const STORE_VISITATIONS = 'pending_visitations';
const STORE_ATTENDANCE = 'pending_attendance';

const IMGBB_API_KEY = import.meta.env.VITE_IMGBB_API_KEY || '';

let dbPromise = null;

function openDB() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            dbPromise = null;
            reject(new Error('IndexedDB is not supported'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains(STORE_IMAGES)) {
                database.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
            }
            if (!database.objectStoreNames.contains(STORE_VISITATIONS)) {
                database.createObjectStore(STORE_VISITATIONS, { keyPath: 'id' });
            }
            if (!database.objectStoreNames.contains(STORE_ATTENDANCE)) {
                database.createObjectStore(STORE_ATTENDANCE, { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => {
            const database = e.target.result;
            database.onclose = () => {
                dbPromise = null;
            };
            database.onversionchange = () => {
                database.close();
                dbPromise = null;
            };
            resolve(database);
        };
        request.onerror = (e) => {
            dbPromise = null;
            reject(e.target.error);
        };
    });

    return dbPromise;
}

// ── Queue Subscription / Event Listener Mechanism ──────────────────────────
const queueListeners = new Set();
let isProcessing = false;
let pendingRetry = false;
let activeListenerSubscribers = 0;
let sharedListenerCleanup = null;

export async function getTotalPendingCount() {
    try {
        const database = await openDB();
        const counts = await Promise.all([
            getStoreCount(database, STORE_IMAGES),
            getStoreCount(database, STORE_VISITATIONS),
            getStoreCount(database, STORE_ATTENDANCE)
        ]);
        return counts.reduce((a, b) => a + b, 0);
    } catch {
        return 0;
    }
}

function getStoreCount(database, storeName) {
    return new Promise((resolve) => {
        try {
            const tx = database.transaction(storeName, 'readonly');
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
        const database = await openDB();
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
            const tx = database.transaction(STORE_IMAGES, 'readwrite');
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
        const database = await openDB();
        const task = {
            id: `vis_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            studentId,
            updates,
            type,
            createdAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = database.transaction(STORE_VISITATIONS, 'readwrite');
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

// ── 3. Attendance & Points Tasks Operations ──────────────────────────────────

export async function addPendingAttendanceTask({ studentId, dateStr, points = 0, attendedLiturgy = false, servantName = '', details = {} }) {
    try {
        const database = await openDB();
        const task = {
            id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            studentId,
            dateStr,
            points,
            attendedLiturgy,
            servantName,
            details,
            createdAt: new Date().toISOString()
        };

        await new Promise((resolve, reject) => {
            const tx = database.transaction(STORE_ATTENDANCE, 'readwrite');
            const store = tx.objectStore(STORE_ATTENDANCE);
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

function getAllFromStore(database, storeName) {
    return new Promise((resolve, reject) => {
        const tx = database.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = (e) => reject(e.target.error);
    });
}

function deleteFromStore(database, storeName, id) {
    return new Promise((resolve, reject) => {
        const tx = database.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
    });
}

// ── Process All Queues (Universal Processor) ────────────────────────────────

export async function processOfflineQueue() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    if (isProcessing) {
        pendingRetry = true;
        return;
    }

    const pendingBefore = await getTotalPendingCount();
    if (pendingBefore === 0) return;

    isProcessing = true;
    pendingRetry = false;
    notifyQueueListeners();

    let syncedStudents = false;

    try {
        const dbInstance = await openDB();

        // ── A. Process Pending Visitations ──────────────────────────────────
        const visitationTasks = await getAllFromStore(dbInstance, STORE_VISITATIONS);
        if (visitationTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${visitationTasks.length} pending visitation(s)...`);
            for (const task of visitationTasks) {
                try {
                    const stRef = doc(db, 'students', task.studentId);
                    await updateDoc(stRef, task.updates);
                    await deleteFromStore(dbInstance, STORE_VISITATIONS, task.id);
                    syncedStudents = true;
                    console.log(`✅ [AutoSync] Visitation synced for student: ${task.studentId}`);
                } catch (taskErr) {
                    if (taskErr?.code === 'not-found' || String(taskErr?.message || '').includes('No document to update')) {
                        await deleteFromStore(dbInstance, STORE_VISITATIONS, task.id).catch(() => {});
                    } else {
                        console.error(`[AutoSync] Visitation task ${task.id} error:`, taskErr);
                    }
                }
            }
        }

        // ── B. Process Pending Attendance ───────────────────────────────────
        const attendanceTasks = await getAllFromStore(dbInstance, STORE_ATTENDANCE);
        if (attendanceTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${attendanceTasks.length} pending attendance record(s)...`);
            for (const task of attendanceTasks) {
                try {
                    const studentRef = doc(db, 'students', task.studentId);
                    const result = await runTransaction(db, async (transaction) => {
                        const studentSnap = await transaction.get(studentRef);
                        if (!studentSnap.exists()) {
                            return { deleted: true };
                        }

                        const studentData = studentSnap.data();
                        const attendance = Array.isArray(studentData.attendance) ? [...studentData.attendance] : [];
                        const liturgyAttendance = Array.isArray(studentData.liturgyAttendance) ? [...studentData.liturgyAttendance] : [];

                        const wasAlreadyPresent = attendance.includes(task.dateStr);
                        if (!wasAlreadyPresent) {
                            attendance.push(task.dateStr);
                        }
                        if (task.attendedLiturgy && !liturgyAttendance.includes(task.dateStr)) {
                            liturgyAttendance.push(task.dateStr);
                        }

                        const pointsToAdd = !wasAlreadyPresent ? (Number(task.points) || 0) : 0;
                        const newPoints = (Number(studentData.points) || 0) + pointsToAdd;

                        transaction.update(studentRef, {
                            attendance,
                            liturgyAttendance,
                            points: newPoints
                        });

                        // Daily attendance doc
                        const dailyAttRef = doc(db, 'attendance', `${task.studentId}_${task.dateStr}`);
                        transaction.set(dailyAttRef, {
                            studentId: task.studentId,
                            date: task.dateStr,
                            status: 'present',
                            pointsAdded: pointsToAdd,
                            attendedLiturgy: task.attendedLiturgy || false,
                            servantName: task.servantName || '',
                            updatedAt: new Date()
                        }, { merge: true });

                        if (pointsToAdd > 0) {
                            const histRef = doc(collection(db, 'pointsHistory'));
                            transaction.set(histRef, {
                                studentId: task.studentId,
                                amount: pointsToAdd,
                                points: pointsToAdd,
                                reason: `حضور أوفلاين تم مزامنته (+${pointsToAdd})`,
                                createdAt: new Date()
                            });
                        }

                        return { deleted: false };
                    });

                    await deleteFromStore(dbInstance, STORE_ATTENDANCE, task.id);
                    if (!result?.deleted) {
                        syncedStudents = true;
                        console.log(`✅ [AutoSync] Attendance synced for student: ${task.studentId}`);
                    }
                } catch (taskErr) {
                    console.error(`[AutoSync] Attendance task ${task.id} error:`, taskErr);
                }
            }
        }

        // ── C. Process Pending Store Images ─────────────────────────────────
        const imageTasks = await getAllFromStore(dbInstance, STORE_IMAGES);
        if (imageTasks.length > 0) {
            console.log(`🔄 [AutoSync] Processing ${imageTasks.length} offline image upload task(s)...`);
            for (const task of imageTasks) {
                try {
                    if (!task.fileDataUrl || typeof task.fileDataUrl !== 'string' || !task.fileDataUrl.includes(',')) {
                        await deleteFromStore(dbInstance, STORE_IMAGES, task.id);
                        continue;
                    }

                    const productRef = doc(db, 'products', task.productId);
                    const preSnap = await getDoc(productRef);
                    if (!preSnap.exists()) {
                        await deleteFromStore(dbInstance, STORE_IMAGES, task.id);
                        continue;
                    }

                    if (!IMGBB_API_KEY) {
                        console.warn('[AutoSync] Missing VITE_IMGBB_API_KEY; skipping image upload.');
                        break;
                    }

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

        // Only invalidate student queries when student records were actually synced
        if (syncedStudents) {
            queryClient.invalidateQueries({ queryKey: ['students'] });
        }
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

    activeListenerSubscribers += 1;

    if (activeListenerSubscribers === 1) {
        let disposed = false;
        let capacitorNetworkHandle = null;

        const triggerSync = () => {
            console.log('🌐 [AutoSync] Network connection active! Triggering full auto-sync for all tasks...');
            processOfflineQueue();
        };

        // 1. Web online event listener
        window.addEventListener('online', triggerSync);

        // 2. Capacitor Network plugin listener (for native Android/iOS mobile)
        try {
            if (Network && typeof Network.addListener === 'function') {
                Network.addListener('networkStatusChange', (status) => {
                    if (status && status.connected) {
                        console.log('📱 [AutoSync] Capacitor network changed to connected!');
                        triggerSync();
                    }
                }).then((handle) => {
                    if (disposed && handle && typeof handle.remove === 'function') {
                        handle.remove().catch(() => {});
                    } else {
                        capacitorNetworkHandle = handle;
                    }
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

        sharedListenerCleanup = () => {
            disposed = true;
            window.removeEventListener('online', triggerSync);
            if (capacitorNetworkHandle && typeof capacitorNetworkHandle.remove === 'function') {
                try {
                    capacitorNetworkHandle.remove();
                } catch {
                    /* ignore cleanup errors */
                }
            }
            clearInterval(interval);
        };
    }

    let cleaned = false;
    return () => {
        if (cleaned) return;
        cleaned = true;
        activeListenerSubscribers = Math.max(0, activeListenerSubscribers - 1);
        if (activeListenerSubscribers === 0 && sharedListenerCleanup) {
            const cleanup = sharedListenerCleanup;
            sharedListenerCleanup = null;
            cleanup();
        }
    };
}

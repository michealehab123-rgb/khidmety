/**
 * offlineQueue.js
 * ─────────────────────────────────────────────────────────────────────────────
 * محرك المزامنة الشامل عند عودة الإنترنت (Universal Auto-Sync Engine)
 * • إدارة طوابير IndexedDB لجميع العمليات (الصور، الحضور والغياب، القداس، والافتقاد)
 * • مزامنة تلقائية فورية بمجرد استشعار عودة الإنترنت (عبر Capacitor Network + Web Online Event)
 * • دعم الزر اليدوي للتحديث وتنبيهات الحالة
 */

import { doc, updateDoc, getDoc, setDoc, writeBatch, collection, db } from '../firebase';
import { Network } from '@capacitor/network';
import { queryClient } from '../lib/queryClient';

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

// ── 3. Attendance & Points Tasks Operations ──────────────────────────────────

export async function addPendingAttendanceTask({ studentId, dateStr, points = 0, attendedLiturgy = false, servantName = '', details = {} }) {
    try {
        const db = await openDB();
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
            const tx = db.transaction(STORE_ATTENDANCE, 'readwrite');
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
                    await updateDoc(stRef, task.updates);
                    await deleteFromStore(dbInstance, STORE_VISITATIONS, task.id);
                    console.log(`✅ [AutoSync] Visitation synced for student: ${task.studentId}`);
                } catch (taskErr) {
                    console.error(`[AutoSync] Visitation task ${task.id} error:`, taskErr);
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
                    const studentSnap = await getDoc(studentRef);

                    if (studentSnap.exists()) {
                        const studentData = studentSnap.data();
                        const attendance = Array.isArray(studentData.attendance) ? [...studentData.attendance] : [];
                        const liturgyAttendance = Array.isArray(studentData.liturgyAttendance) ? [...studentData.liturgyAttendance] : [];

                        if (!attendance.includes(task.dateStr)) {
                            attendance.push(task.dateStr);
                        }
                        if (task.attendedLiturgy && !liturgyAttendance.includes(task.dateStr)) {
                            liturgyAttendance.push(task.dateStr);
                        }

                        const newPoints = (studentData.points || 0) + (task.points || 0);

                        const batch = writeBatch(db);
                        batch.update(studentRef, {
                            attendance,
                            liturgyAttendance,
                            points: newPoints
                        });

                        // Daily attendance doc
                        const dailyAttRef = doc(db, 'attendance', `${task.studentId}_${task.dateStr}`);
                        batch.set(dailyAttRef, {
                            studentId: task.studentId,
                            date: task.dateStr,
                            status: 'present',
                            pointsAdded: task.points || 0,
                            attendedLiturgy: task.attendedLiturgy || false,
                            servantName: task.servantName || '',
                            updatedAt: new Date()
                        }, { merge: true });

                        if (task.points > 0) {
                            const histRef = doc(collection(db, 'pointsHistory'));
                            batch.set(histRef, {
                                studentId: task.studentId,
                                amount: task.points,
                                points: task.points,
                                reason: `حضور أوفلاين تم مزامنته (+${task.points})`,
                                createdAt: new Date()
                            });
                        }

                        await batch.commit();
                        await deleteFromStore(dbInstance, STORE_ATTENDANCE, task.id);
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

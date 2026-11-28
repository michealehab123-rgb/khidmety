// ===================================================================
// firebase-messaging-sw.js
// Service Worker مخصص لاستقبال إشعارات Firebase في الخلفية (Background Push)
// ===================================================================

// استخدام نفس نسخة Firebase المستخدمة في المشروع (compat mode لازم في SW)
importScripts('https://www.gstatic.com/firebasejs/12.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.8.0/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyD5j3-Gvs3fBkbkFCQypFQ4uZBB3nhAWeI",
  authDomain: "sunday-school-1ecad.firebaseapp.com",
  projectId: "sunday-school-1ecad",
  storageBucket: "sunday-school-1ecad.firebasestorage.app",
  messagingSenderId: "226413393015",
  appId: "1:226413393015:web:c6dde83def51958b748272",
  measurementId: "G-FVZGB50RKS"
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

// ===== استقبال الإشعارات في الخلفية (لما الأبليكيشن مقفول أو في الخلفية) =====
messaging.onBackgroundMessage((payload) => {
  console.log('[FCM SW] Background message received:', payload);

  // لو الإشعار يحتوي على notification payload، المتصفح يعرضه تلقائياً لتجنب التكرار
  if (payload?.notification) return;

  // نقوم بعرض الإشعار يدوياً لرسائل الـ data-only لضمان تشغيل الأيكونة وتوجيه المستخدم عند الضغط
  const notificationTitle = payload.data?.title || 'إشعار جديد';
  const notificationOptions = {
    body: payload.data?.body || '',
    icon: '/web-app-manifest-192x192.png',
    badge: '/favicon-96x96.png',
    tag: payload.data?.tag || `msg-${Date.now()}`,
    data: payload.data || {},
    requireInteraction: false,
    vibrate: [200, 100, 200],
    actions: [
      { action: 'open', title: 'فتح التطبيق' }
    ]
  };
  return self.registration.showNotification(notificationTitle, notificationOptions);
});

// ===== التعامل مع click على الإشعار =====
self.addEventListener('notificationclick', (event) => {
  console.log('[FCM SW] Notification click received:', event);
  event.notification.close();

  const rawTarget = event.notification?.data?.url || event.notification?.data?.click_action || '/';
  let targetUrl = '/';
  try {
    const resolved = new URL(rawTarget, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = resolved.href;
    } else {
      targetUrl = self.location.origin + '/';
    }
  } catch {
    targetUrl = self.location.origin + '/';
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // لو التطبيق مفتوح بالفعل، بنعمله focus ونوجّهه للرابط المطلوب إن أمكن
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          if (targetUrl !== self.location.origin + '/' && 'navigate' in client) {
            return client.navigate(targetUrl).then((navigatedClient) => (navigatedClient || client).focus());
          }
          return client.focus();
        }
      }
      // لو مش مفتوح، بنفتحه على الرابط المطلوب
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

// ===== الاستماع لطلب تفعيل التحديث يدوياً عند موافقة المستخدم =====
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
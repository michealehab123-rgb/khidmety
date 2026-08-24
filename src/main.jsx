import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// ✅ تسجيل sw.js الخاص بالـ PWA في وضع الإنتاج فقط (Production) لمنع التعارض في وضع التطوير (Dev)
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((registration) => {
        console.log('[SW] sw.js registered successfully:', registration.scope);

        // إذا كان هناك Service Worker في حالة الانتظار والتطبيق يعمل بشرط وجود controller نشط سابقاً
        if (registration.waiting && navigator.serviceWorker.controller) {
          window.dispatchEvent(new Event('swUpdateAvailable'));
        }

        // الاستماع لوجود تحديث جديد أثناء تشغيل التطبيق
        registration.onupdatefound = () => {
          const installingWorker = registration.installing;
          if (installingWorker) {
            installingWorker.onstatechange = () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('[SW] New version available!');
                window.dispatchEvent(new Event('swUpdateAvailable'));
              }
            };
          }
        };
      })
      .catch((err) => {
        console.error('[SW] Failed to register sw.js:', err);
      });
  } else {
    // في وضع التطوير المحلي (Dev Mode): إلغاء أي Service Worker قديم لمنع مشاكل الكاش
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        registration.unregister();
      }
    });
    if ('caches' in window) {
      caches.keys().then((names) => {
        for (const name of names) {
          caches.delete(name);
        }
      });
    }
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
import { useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Capacitor } from '@capacitor/core';

export default function MobileNativeBridge() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;

    let disposed = false;
    let nativeBackHandle = null;

    // 1. Hide Splash Screen smoothly on launch
    SplashScreen.hide().catch(() => {});

    // 2. Configure Status Bar
    const updateStatusBar = async () => {
      try {
        const isDark = document.documentElement.classList.contains('dark');
        await StatusBar.setStyle({
          style: isDark ? Style.Dark : Style.Light
        });
        await StatusBar.setBackgroundColor({
          color: isDark ? '#0f172a' : '#ffffff'
        });
      } catch (err) {
        console.warn('[StatusBar] Bridge config skipped or unsupported:', err);
      }
    };

    updateStatusBar();

    // 3. Android Hardware Back Button listener
    CapApp.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname.replace(/\/$/, '') || '/';
      const searchParams = new URLSearchParams(window.location.search);
      const activeTab = searchParams.get('tab');
      const hasSubTab = Boolean(activeTab && activeTab !== 'master_console');
      const isRootOrAuth = [
        '/',
        '/login',
        '/admin/login',
        '/parent/login',
        '/student/dashboard',
        '/parent/dashboard',
        '/admin',
        '/servant',
        '/servant/profile'
      ].includes(path);

      if (isRootOrAuth && !hasSubTab) {
        // Exit app gracefully if already on primary home / dashboard
        CapApp.exitApp();
      } else if (canGoBack || window.history.length > 1) {
        window.history.back();
      } else {
        CapApp.exitApp();
      }
    }).then((handle) => {
      if (disposed && handle && typeof handle.remove === 'function') {
        handle.remove().catch(() => {});
      } else {
        nativeBackHandle = handle;
      }
    }).catch(() => {});

    // Observer for dark mode changes to sync Status Bar
    const observer = new MutationObserver(() => {
      updateStatusBar();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      disposed = true;
      if (nativeBackHandle && typeof nativeBackHandle.remove === 'function') {
        nativeBackHandle.remove().catch(() => {});
      }
      observer.disconnect();
    };
  }, []);

  return null;
}

import { useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Capacitor } from '@capacitor/core';
import { useNavigate, useLocation } from 'react-router-dom';

export default function MobileNativeBridge() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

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
    const backButtonHandler = CapApp.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname;
      const isRootOrAuth = ['/', '/login', '/admin/login', '/student/dashboard', '/admin', '/servant'].includes(path);

      if (isRootOrAuth) {
        // Exit app gracefully if already on primary home / dashboard
        CapApp.exitApp();
      } else if (canGoBack || window.history.length > 1) {
        window.history.back();
      } else {
        CapApp.exitApp();
      }
    });

    // Observer for dark mode changes to sync Status Bar
    const observer = new MutationObserver(() => {
      updateStatusBar();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      backButtonHandler.then(h => h.remove()).catch(() => {});
      observer.disconnect();
    };
  }, [location, navigate]);

  return null;
}

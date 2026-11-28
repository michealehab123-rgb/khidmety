import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { auth } from '../firebase';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  signOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from 'firebase/auth';
import { doc, onSnapshot, db, getDoc, getDocFromCache, updateDoc, arrayRemove, deleteField } from '../firebase';
import { getMessaging, getToken, deleteToken } from 'firebase/messaging';

const AuthContext = createContext();

// دالة موحدة لتنظيف الحروف العربي لضمان دقة مقارنة الرتب
const normalizeArabic = (str) => {
  if (!str) return '';
  return str
    .replace(/[أإآا]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/[ةه]/g, 'ه')
    .trim();
};

export function AuthProvider({ children }) {
  const getInitialCachedServant = () => {
    const svId = localStorage.getItem('servantId');
    if (!svId) return null;
    const activeType = localStorage.getItem('activeAccountType');
    if (activeType && (activeType === 'student' || activeType === 'parent')) return null;
    try {
      const cached = localStorage.getItem('cachedServantProfile');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (String(parsed.id) === String(svId) || String(parsed.code) === String(svId))) {
          return parsed;
        }
      }
      const saved = localStorage.getItem('savedAccounts');
      if (saved) {
        const list = JSON.parse(saved);
        const match = list.find(a => String(a.id) === String(svId) || String(a.code) === String(svId));
        if (match && match.type !== 'student' && match.type !== 'parent') {
          const isGenAdminMatch = match.type === 'admin' ||
            String(match.id) === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
            (match.email && String(match.email).toLowerCase() === 'michealehab123@gmail.com');
          return {
            id: String(match.id),
            ...match,
            ...(isGenAdminMatch ? { role: match.role || 'أمين عام', isGeneralAdmin: true } : {})
          };
        }
      }
    } catch (e) {
      console.warn("Failed to parse cached servant profile:", e);
    }
    return undefined;
  };

  const getInitialCachedStudent = () => {
    const sId = localStorage.getItem('studentId');
    if (!sId) return null;
    try {
      const cached = localStorage.getItem('cachedStudentProfile');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (String(parsed.id) === String(sId) || String(parsed.code) === String(sId))) {
          return parsed;
        }
      }
      const saved = localStorage.getItem('savedAccounts');
      if (saved) {
        const list = JSON.parse(saved);
        const match = list.find(a => String(a.id) === String(sId) || String(a.code) === String(sId));
        if (match && match.type === 'student') {
          return { id: String(match.id), ...match };
        }
      }
    } catch (e) {
      console.warn("Failed to parse cached student profile:", e);
    }
    return null;
  };

  const getInitialCachedParent = () => {
    const pId = localStorage.getItem('parentId');
    if (!pId) return null;
    try {
      const cached = localStorage.getItem('cachedParentProfile');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (String(parsed.id) === String(pId) || String(parsed.phone) === String(pId))) {
          return parsed;
        }
      }
      const saved = localStorage.getItem('savedAccounts');
      if (saved) {
        const list = JSON.parse(saved);
        const match = list.find(a => (String(a.id) === String(pId) || String(a.phone) === String(pId) || String(a.code) === String(pId)) && a.type === 'parent');
        if (match) {
          return { id: String(match.id), ...match };
        }
      }
    } catch (e) {
      console.warn("Failed to parse cached parent profile:", e);
    }
    return null;
  };

  const [user, setUser] = useState(null); // General Admin (Firebase Auth)
  const [servant, setServant] = useState(getInitialCachedServant); 
  const [student, setStudent] = useState(getInitialCachedStudent);
  const [parent, setParent] = useState(getInitialCachedParent);

  const isAccountSavedInMultiList = (id) => {
    if (!id) return false;
    try {
      const saved = localStorage.getItem('savedAccounts');
      if (!saved) return false;
      const list = JSON.parse(saved);
      return Array.isArray(list) && list.some(acc => String(acc.id) === String(id) || String(acc.code || '') === String(id) || String(acc.phone || '') === String(id));
    } catch {
      return false;
    }
  };

  // Helper to handle session expiration on startup
  const getInitialStudentId = () => {
    const sId = localStorage.getItem('studentId');
    if (!sId) return null;

    const activeType = localStorage.getItem('activeAccountType');
    if (activeType && activeType !== 'student') return null;

    const isRemembered = localStorage.getItem('rememberMe') === 'true';
    const hasTempSession = sessionStorage.getItem('tempSessionActive') === 'true';
    const isSaved = isAccountSavedInMultiList(sId);

    if (!isRemembered && !hasTempSession && !isSaved) {
      localStorage.removeItem('studentId');
      localStorage.removeItem('studentLastPasswordUpdate');
      localStorage.removeItem('studentLastPasswordUpdateId');
      return null;
    }
    return sId;
  };

  const getInitialServantId = () => {
    const svId = localStorage.getItem('servantId');
    if (!svId) return null;

    const activeType = localStorage.getItem('activeAccountType');
    if (activeType && (activeType === 'student' || activeType === 'parent')) return null;

    const isRemembered = localStorage.getItem('rememberMe') === 'true';
    const hasTempSession = sessionStorage.getItem('tempSessionActive') === 'true';
    const isSaved = isAccountSavedInMultiList(svId);

    if (!isRemembered && !hasTempSession && !isSaved) {
      localStorage.removeItem('servantId');
      return null;
    }
    return svId;
  };

  const getInitialParentId = () => {
    const pId = localStorage.getItem('parentId');
    if (!pId) return null;

    const activeType = localStorage.getItem('activeAccountType');
    if (activeType && activeType !== 'parent') return null;

    const isRemembered = localStorage.getItem('rememberMe') === 'true';
    const hasTempSession = sessionStorage.getItem('tempSessionActive') === 'true';
    const isSaved = isAccountSavedInMultiList(pId);

    if (!isRemembered && !hasTempSession && !isSaved) {
      localStorage.removeItem('parentId');
      localStorage.removeItem('cachedParentProfile');
      return null;
    }
    return pId;
  };

  const [studentId, setStudentId] = useState(getInitialStudentId);
  const [servantIdState, setServantIdState] = useState(getInitialServantId);
  const [parentIdState, setParentIdState] = useState(getInitialParentId);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [loading, setLoading] = useState(() => {
    // If we already recovered servant, student or parent from local cache, don't block in loading state
    if (servant || student || parent) return false;
    // Otherwise wait for Firebase Auth / Firestore session initialization
    return true;
  });

  // Cascading Store configurations
  const [storeVisible, setStoreVisible] = useState(true);
  const [storeEnabled, setStoreEnabled] = useState(true);
  const [storeSchedule, setStoreSchedule] = useState(null);

  // Page Lock settings (fetched once on load to minimize reads)
  const [pageLocks, setPageLocks] = useState({});

  // App General Settings (fetched once on load)
  const [appSettings, setAppSettings] = useState({
    churchName: '',
    schoolName: '',
    academicYear: '',
    logoUrl: '',
    socialLinks: {
      facebook: '',
      whatsapp: '',
      youtube: '',
      instagram: '',
      website: '',
      mapsUrl: '',
      phoneNumbers: [],
      whatsappLinks: [],
    }
  });

  const refreshAppSettings = async () => {
    try {
      const docRef = doc(db, 'settings', 'general_info');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setAppSettings(prev => ({ ...prev, ...docSnap.data() }));
      }
    } catch (err) {
      console.error("Error refreshing general_info settings:", err);
    }
  };

  useEffect(() => {
    // Realtime listener for page locks
    const locksDocRef = doc(db, 'settings', 'page_locks');
    const unsubscribeLocks = onSnapshot(locksDocRef, (docSnap) => {
      if (docSnap.exists()) {
        setPageLocks(docSnap.data() || {});
      } else {
        setPageLocks({});
      }
    }, (err) => {
      if (err?.code !== 'permission-denied') {
        console.error("Error listening to page locks:", err);
      }
    });

    // Realtime listener for appSettings / general_info
    const docRef = doc(db, 'settings', 'general_info');
    const unsubscribeSettings = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setAppSettings(prev => ({ ...prev, ...docSnap.data() }));
      }
    }, (err) => {
      if (err?.code !== 'permission-denied') {
        console.error("Error listening to general_info settings:", err);
      }
    });

    return () => {
      unsubscribeLocks();
      unsubscribeSettings();
    };
  }, []);

  // 1. Monitor General Admin (Firebase Auth)
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (authUser) => {
      setUser(authUser);
      if (authUser) {
        setStudentId(null);
        setStudent(null);
        setParentIdState(null);
        setParent(null);
        localStorage.removeItem('studentId');
        localStorage.removeItem('parentId');

        const isKnownGeneralAdmin = authUser.uid === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                                    authUser.email?.toLowerCase() === 'michealehab123@gmail.com';

        if (isKnownGeneralAdmin) {
          const fallbackAdminProfile = {
            id: authUser.uid,
            name: authUser.displayName || authUser.email?.split('@')[0] || 'الأمين العام',
            email: authUser.email || '',
            photoUrl: authUser.photoURL || null,
            role: 'أمين عام',
            isGeneralAdmin: true,
            status: 'approved',
            isActive: true
          };
          setServant(prev => {
            if (prev && String(prev.id) === String(authUser.uid) && prev.isGeneralAdmin === true) {
              return prev;
            }
            try { localStorage.setItem('cachedServantProfile', JSON.stringify(fallbackAdminProfile)); } catch {}
            return fallbackAdminProfile;
          });
          setServantIdState(authUser.uid);
          localStorage.setItem('servantId', authUser.uid);
          localStorage.setItem('activeAccountType', 'admin');
          setAuthInitialized(true);
          setLoading(false);

          // تحديث اختياري في الخلفية من جدول users دون تعطيل فتح الصفحة أو إحداث رعشة
          getDoc(doc(db, 'users', authUser.uid)).then((userSnap) => {
            if (userSnap.exists()) {
              const data = userSnap.data();
              setServant(prev => {
                const nextName = data.name || prev?.name || fallbackAdminProfile.name;
                const nextPhoto = data.photoUrl || prev?.photoUrl || fallbackAdminProfile.photoUrl;
                if (prev && prev.name === nextName && prev.photoUrl === nextPhoto && prev.isGeneralAdmin === true) {
                  return prev;
                }
                const updated = {
                  ...fallbackAdminProfile,
                  ...data,
                  id: authUser.uid,
                  name: nextName,
                  photoUrl: nextPhoto,
                  role: data.role || 'أمين عام',
                  isGeneralAdmin: true
                };
                try { localStorage.setItem('cachedServantProfile', JSON.stringify(updated)); } catch {}
                return updated;
              });
            }
          }).catch(() => {});
          return;
        }
        
        try {
          // Fetch the servant document from Firestore
          const docRef = doc(db, 'servants', authUser.uid);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const data = docSnap.data();
            const roleNorm = normalizeArabic(data.role);
            const isGeneralAdminUser = isKnownGeneralAdmin ||
                                       docSnap.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                                       data.isGeneralAdmin === true || 
                                       roleNorm === 'امين عام' || 
                                       roleNorm === 'خادم عام' || 
                                       roleNorm === 'عام' || 
                                       roleNorm === 'admin';

            if (!isGeneralAdminUser && (data.status !== 'approved' || data.isActive === false)) {
              await auth.signOut();
              setServant(null);
              setServantIdState(null);
              localStorage.removeItem('servantId');
              localStorage.removeItem('cachedServantProfile');
              setAuthInitialized(true);
              setLoading(false);
              return;
            }
            const resolvedProfile = {
              id: docSnap.id,
              ...data,
              ...(isGeneralAdminUser ? { isGeneralAdmin: true, role: data.role || 'أمين عام' } : {})
            };
            setServant(resolvedProfile);
            setServantIdState(docSnap.id);
            localStorage.setItem('servantId', docSnap.id);
            localStorage.setItem('activeAccountType', isGeneralAdminUser ? 'admin' : 'servant');
            try { localStorage.setItem('cachedServantProfile', JSON.stringify(resolvedProfile)); } catch {}
          } else {
            const userRef = doc(db, 'users', authUser.uid);
            const userSnap = await getDoc(userRef);
            if (userSnap.exists()) {
              const data = userSnap.data();
              const roleNorm = normalizeArabic(data.role);
              const isGeneralAdminUser = isKnownGeneralAdmin ||
                                         data.isGeneralAdmin === true ||
                                         roleNorm === 'امين عام' || 
                                         roleNorm === 'خادم عام' || 
                                         roleNorm === 'عام' || 
                                         roleNorm === 'admin';
              if (!isGeneralAdminUser && (data.status === 'rejected' || data.status === 'deleted' || data.isActive === false)) {
                await auth.signOut();
                setServant(null);
                setServantIdState(null);
                localStorage.removeItem('servantId');
                localStorage.removeItem('cachedServantProfile');
                setAuthInitialized(true);
                setLoading(false);
                return;
              }
              const isAllowedUser = isGeneralAdminUser ||
                                    roleNorm.includes('فصل') || 
                                    roleNorm.includes('مرحله') || 
                                    roleNorm.includes('خادم');
              if (isAllowedUser) {
                const resolvedProfile = {
                  id: userSnap.id,
                  ...data,
                  ...(isGeneralAdminUser ? { isGeneralAdmin: true, role: data.role || 'أمين عام' } : {})
                };
                setServant(resolvedProfile);
                setServantIdState(userSnap.id);
                localStorage.setItem('servantId', userSnap.id);
                localStorage.setItem('activeAccountType', isGeneralAdminUser ? 'admin' : 'servant');
                try { localStorage.setItem('cachedServantProfile', JSON.stringify(resolvedProfile)); } catch {}
              } else {
                setServant(null);
                setServantIdState(null);
              }
            } else {
              // Pure Firebase Auth Admin account without a servants/users document
              const fallbackAdminProfile = {
                id: authUser.uid,
                name: authUser.displayName || authUser.email?.split('@')[0] || 'الأمين العام',
                email: authUser.email || '',
                photoUrl: authUser.photoURL || null,
                role: 'أمين عام',
                isGeneralAdmin: true,
                status: 'approved',
                isActive: true
              };
              setServant(fallbackAdminProfile);
              setServantIdState(authUser.uid);
              localStorage.setItem('servantId', authUser.uid);
              localStorage.setItem('activeAccountType', 'admin');
              try { localStorage.setItem('cachedServantProfile', JSON.stringify(fallbackAdminProfile)); } catch {}
            }
          }
        } catch (err) {
          console.error("Error fetching auth user role:", err);
          // ✅ لو الإيرور بسبب أوفلاين، نحاول نجيب البيانات من الكاش
          const isOfflineError = !navigator.onLine ||
            err?.code === 'unavailable' ||
            err?.code === 'failed-precondition';
          if (isOfflineError) {
            try {
              const docRef = doc(db, 'servants', authUser.uid);
              const cachedSnap = await getDocFromCache(docRef);
              if (cachedSnap.exists()) {
                setServant({ id: cachedSnap.id, ...cachedSnap.data() });
                setServantIdState(cachedSnap.id);
                localStorage.setItem('servantId', cachedSnap.id);
              } else {
                const fallbackAdminProfile = {
                  id: authUser.uid,
                  name: authUser.displayName || authUser.email?.split('@')[0] || 'الأمين العام',
                  email: authUser.email || '',
                  photoUrl: authUser.photoURL || null,
                  role: 'أمين عام',
                  isGeneralAdmin: true,
                  status: 'approved',
                  isActive: true
                };
                setServant(prev => prev || fallbackAdminProfile);
                setServantIdState(authUser.uid);
                localStorage.setItem('servantId', authUser.uid);
              }
            } catch (cacheErr) {
              // الكاش مش موجود، نحتفظ بالـ servant اللي في الـ state لو موجود
              console.warn("Cache also unavailable:", cacheErr);
              const fallbackAdminProfile = {
                id: authUser.uid,
                name: authUser.displayName || authUser.email?.split('@')[0] || 'الأمين العام',
                email: authUser.email || '',
                photoUrl: authUser.photoURL || null,
                role: 'أمين عام',
                isGeneralAdmin: true,
                status: 'approved',
                isActive: true
              };
              setServant(prev => prev || fallbackAdminProfile);
              setServantIdState(authUser.uid);
            }
          } else if (isKnownGeneralAdmin) {
            const fallbackAdminProfile = {
              id: authUser.uid,
              name: authUser.displayName || authUser.email?.split('@')[0] || 'الأمين العام',
              email: authUser.email || '',
              photoUrl: authUser.photoURL || null,
              role: 'أمين عام',
              isGeneralAdmin: true,
              status: 'approved',
              isActive: true
            };
            setServant(fallbackAdminProfile);
            setServantIdState(authUser.uid);
            localStorage.setItem('servantId', authUser.uid);
            localStorage.setItem('activeAccountType', 'admin');
          } else {
            setServant(null);
            setServantIdState(null);
          }
        }
        setAuthInitialized(true);
        setLoading(false);
      } else {
        setAuthInitialized(true);
        const storedServantId = localStorage.getItem('servantId');
        const storedStudentId = localStorage.getItem('studentId');
        const storedParentId = localStorage.getItem('parentId');
        if (!storedServantId && !storedStudentId && !storedParentId) {
          setServant(null); // حل الـ undefined إلى null لإنهاء التحميل بأمان
          setLoading(false);
        }
      }
    });

    return () => unsubscribeAuth();
  }, []);

  // 2. Monitor Servant Session
  useEffect(() => {
    if (!authInitialized) return;
    if (user) return; 
    if (!servantIdState) {
      setServant(null);
      if (!studentId && !parentIdState) setLoading(false);
      return;
    }

    if (!servant) setLoading(true);
    const unsubscribeSnapshot = onSnapshot(doc(db, 'servants', servantIdState), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const roleNorm = normalizeArabic(data.role);
        const isGeneralAdminUser = docSnap.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                                   data.isGeneralAdmin === true || 
                                   roleNorm === 'امين عام' || 
                                   roleNorm === 'خادم عام' || 
                                   roleNorm === 'عام' ||
                                   roleNorm === 'admin';

        if (!isGeneralAdminUser && (data.status !== 'approved' || data.isActive === false)) {
          localStorage.removeItem('servantId');
          localStorage.removeItem('cachedServantProfile');
          setServantIdState(null);
          setServant(null);
          window.location.href = '/login';
        } else {
          const updated = { id: docSnap.id, ...data };
          setServant(updated);
          try { localStorage.setItem('cachedServantProfile', JSON.stringify(updated)); } catch {}
        }
      } else {
        const activeType = localStorage.getItem('activeAccountType');
        const isCachedGeneralAdmin = activeType === 'admin' ||
                                     servantIdState === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                                     servant?.isGeneralAdmin === true ||
                                     normalizeArabic(servant?.role) === 'امين عام';
        if (isCachedGeneralAdmin) {
          const fallbackAdmin = servant || {
            id: servantIdState,
            name: 'الأمين العام',
            role: 'أمين عام',
            isGeneralAdmin: true,
            status: 'approved',
            isActive: true
          };
          setServant(fallbackAdmin);
        } else if (navigator.onLine) {
          localStorage.removeItem('servantId');
          localStorage.removeItem('cachedServantProfile');
          setServantIdState(null);
          setServant(null);
        }
      }
      setLoading(false);
    }, (error) => {
      console.error("Error fetching servant snapshot:", error);
      const isOfflineError = !navigator.onLine ||
        error?.code === 'unavailable' ||
        error?.code === 'failed-precondition';
      if (!isOfflineError && navigator.onLine) {
        setServant(null);
      }
      setLoading(false);
    });

    return () => unsubscribeSnapshot();
  }, [authInitialized, servantIdState, user, studentId, parentIdState]);

  // 3. Monitor Student Session
  useEffect(() => {
    if (!authInitialized) return;
    if (user) return; 
    if (!studentId) {
      setStudentId(null);
      setStudent(null);
      if (!servantIdState && !parentIdState) setLoading(false);
      return;
    }

    if (!student) setLoading(true);
    const unsubscribeSnapshot = onSnapshot(doc(db, 'students', studentId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const updatedStudent = { id: docSnap.id, ...data };
        setStudent(updatedStudent);
        try { localStorage.setItem('cachedStudentProfile', JSON.stringify(updatedStudent)); } catch {}
        
        const storedLastUpdate = localStorage.getItem('studentLastPasswordUpdate');
        const storedLastUpdateStudentId = localStorage.getItem('studentLastPasswordUpdateId');
        const currentLastUpdate = data.lastPasswordUpdate ? 
          (data.lastPasswordUpdate.toMillis ? data.lastPasswordUpdate.toMillis() : data.lastPasswordUpdate) 
          : 0;

        if (storedLastUpdateStudentId === docSnap.id && storedLastUpdate && String(currentLastUpdate) !== String(storedLastUpdate)) {
          localStorage.removeItem('studentId');
          localStorage.removeItem('cachedStudentProfile');
          localStorage.removeItem('studentLastPasswordUpdate');
          localStorage.removeItem('studentLastPasswordUpdateId');
          setStudentId(null);
          setStudent(null);
          window.location.href = '/login';
        } else {
          localStorage.setItem('studentLastPasswordUpdate', String(currentLastUpdate));
          localStorage.setItem('studentLastPasswordUpdateId', docSnap.id);
        }
      } else {
        if (navigator.onLine) {
          localStorage.removeItem('studentId');
          localStorage.removeItem('cachedStudentProfile');
          setStudentId(null);
          setStudent(null);
        }
      }
      setLoading(false);
    }, (error) => {
      console.error("Error fetching student snapshot:", error);
      const isOfflineError = !navigator.onLine ||
        error?.code === 'unavailable' ||
        error?.code === 'failed-precondition';
      if (!isOfflineError && navigator.onLine) {
        setStudent(null);
      }
      setLoading(false);
    });

    return () => unsubscribeSnapshot();
  }, [authInitialized, studentId, user, servantIdState, parentIdState]);

  // 4. Cascading Store Config Monitor
  useEffect(() => {
    if (!studentId || !student) {
      setStoreVisible(true);
      setStoreEnabled(true);
      setStoreSchedule(null);
      return;
    }

    const getSafeClassId = (className) => {
      if (!className) return '';
      return className.replace(/\//g, '-');
    };

    const getStudentStage = (studentData) => {
      if (!studentData) return '';
      let rawStage = studentData.stage || studentData.assignedStage || '';
      if (rawStage) return rawStage;
      const grade = studentData.schoolGrade || studentData.assignedClass || '';
      const normalizedGrade = grade.trim();
      if (
        normalizedGrade.includes('ابتدائي') || 
        normalizedGrade.includes('ابتدائى') || 
        normalizedGrade.includes('حضانة') || 
        normalizedGrade.includes('ملائكة')
      ) return 'ابتدائي';
      if (normalizedGrade.includes('اعدادي') || normalizedGrade.includes('اعدادى')) return 'اعدادي';
      if (normalizedGrade.includes('ثانوي') || normalizedGrade.includes('ثانوى')) return 'ثانوي';
      return '';
    };

    const studentClass = student.assignedClass || student.schoolGrade || '';
    const studentStage = getStudentStage(student);
    const safeClassId = getSafeClassId(studentClass);

    const docRefs = {
      global: doc(db, 'store_config', 'global')
    };
    if (studentStage) {
      docRefs.stage = doc(db, 'store_config', `stage-${studentStage}`);
    }
    if (safeClassId) {
      docRefs.class = doc(db, 'store_config', safeClassId);
    }

    let snaps = { global: null, stage: null, class: null };

    const updateResolvedConfig = () => {
      let resolvedVisible = true;
      let resolvedEnabled = true;
      let resolvedSchedule = null;

      if (snaps.class && snaps.class.exists()) {
        const data = snaps.class.data();
        if (data.storeVisible !== undefined) resolvedVisible = data.storeVisible;
        if (data.storeEnabled !== undefined) resolvedEnabled = data.storeEnabled;
        else if (data.isOpen !== undefined) resolvedEnabled = data.isOpen;
        resolvedSchedule = data;
      }
      else if (snaps.stage && snaps.stage.exists()) {
        const data = snaps.stage.data();
        if (data.storeVisible !== undefined) resolvedVisible = data.storeVisible;
        if (data.storeEnabled !== undefined) resolvedEnabled = data.storeEnabled;
        else if (data.isOpen !== undefined) resolvedEnabled = data.isOpen;
        resolvedSchedule = data;
      }
      else if (snaps.global && snaps.global.exists()) {
        const data = snaps.global.data();
        if (data.storeVisible !== undefined) resolvedVisible = data.storeVisible;
        if (data.storeEnabled !== undefined) resolvedEnabled = data.storeEnabled;
        else if (data.isOpen !== undefined) resolvedEnabled = data.isOpen;
        resolvedSchedule = data;
      }

      setStoreVisible(resolvedVisible);
      setStoreEnabled(resolvedEnabled);
      setStoreSchedule({
        ...resolvedSchedule,
        isOpen: resolvedEnabled,
        storeEnabled: resolvedEnabled,
        storeVisible: resolvedVisible
      });
    };

    const unsubs = [];

    unsubs.push(onSnapshot(docRefs.global, (snap) => {
      snaps.global = snap;
      updateResolvedConfig();
    }, (err) => console.error("Error global config snapshot:", err)));

    if (docRefs.stage) {
      unsubs.push(onSnapshot(docRefs.stage, (snap) => {
        snaps.stage = snap;
        updateResolvedConfig();
      }, (err) => console.error("Error stage config snapshot:", err)));
    }

    if (docRefs.class) {
      unsubs.push(onSnapshot(docRefs.class, (snap) => {
        snaps.class = snap;
        updateResolvedConfig();
      }, (err) => console.error("Error class config snapshot:", err)));
    }

    return () => {
      unsubs.forEach(unsub => unsub());
    };
  }, [studentId, student]);

  const performPurge = async () => {
    console.log('[Auth Cleanup] Initiating purification campaign...');
    
    // 1. Identify active session user IDs across all potential roles
    const activeServantId = servant?.id || servantIdState || localStorage.getItem('servantId');
    const activeStudentId = student?.id || studentId || localStorage.getItem('studentId');
    const activeAuthUid = user?.uid || auth.currentUser?.uid;

    // 2. Non-blocking FCM token cleanup safeguard (with 1s timeout to prevent hanging on serviceWorker.ready)
    const purgeFCM = async () => {
      try {
        if (!('serviceWorker' in navigator)) return;
        const messaging = getMessaging();
        const swReadyPromise = Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('SW ready timeout')), 1000))
        ]);
        const registration = await swReadyPromise.catch(() => null);
        const currentToken = await getToken(messaging, {
          vapidKey: 'BDnkjGySbQVnoSQXpcJB5YafONwklqK5edNUoEuyTJqOdYz2PvQby40zDrT5303ukwxwa_sIBDUqLZ43LUE6L-g',
          serviceWorkerRegistration: registration || undefined
        }).catch(() => null);

        if (currentToken) {
          if (activeServantId) {
            await updateDoc(doc(db, 'servants', activeServantId), {
              fcmToken: deleteField(),
              fcmTokens: deleteField()
            }).catch(() => {});
          }
          if (activeStudentId) {
            await updateDoc(doc(db, 'students', activeStudentId), {
              fcmToken: deleteField(),
              fcmTokens: deleteField()
            }).catch(() => {});
          }
          if (activeAuthUid) {
            await updateDoc(doc(db, 'servants', activeAuthUid), {
              fcmToken: deleteField(),
              fcmTokens: deleteField()
            }).catch(() => {});
            await updateDoc(doc(db, 'users', activeAuthUid), {
              fcmToken: deleteField(),
              fcmTokens: deleteField()
            }).catch(() => {});
          }
          await deleteToken(messaging).catch(() => {});
          console.log('[Auth Cleanup] Old FCM Token purged from Firestore and client.');
        }
      } catch (err) {
        console.warn('[Auth Cleanup] FCM Token cleanup warning:', err);
      }
    };

    // Run FCM purge in background without blocking login/logout flow
    purgeFCM().catch(() => {});

    // 3. Clear localStorage and sessionStorage keys of previous accounts
    localStorage.removeItem('activeAccountType');
    localStorage.removeItem('servantId');
    localStorage.removeItem('cachedServantProfile');
    localStorage.removeItem('studentId');
    localStorage.removeItem('cachedStudentProfile');
    localStorage.removeItem('parentId');
    localStorage.removeItem('cachedParentProfile');
    localStorage.removeItem('studentLastPasswordUpdate');
    localStorage.removeItem('studentLastPasswordUpdateId');
    localStorage.removeItem('rememberMe');
    sessionStorage.removeItem('tempSessionActive');

    // 4. Reset React states
    setServant(null);
    setServantIdState(null);
    setStudentId(null);
    setStudent(null);
    setParent(null);
    setParentIdState(null);
    setUser(null);
    setStoreVisible(true);
    setStoreEnabled(true);
    setStoreSchedule(null);

    // 5. Sign out Firebase Auth session
    await signOut(auth).catch(() => {});
    console.log('[Auth Cleanup] Completed client-side and session reset.');
  };

  const login = async (email, password, rememberMe = false) => {
    await performPurge();

    const persistenceType = rememberMe ? browserLocalPersistence : browserSessionPersistence;
    await setPersistence(auth, persistenceType);
    const res = await signInWithEmailAndPassword(auth, email, password);

    if (res.user) {
      setUser(res.user);
      localStorage.setItem('servantId', res.user.uid);
      setServantIdState(res.user.uid);
      localStorage.setItem('rememberMe', rememberMe ? 'true' : 'false');
      if (!rememberMe) {
        sessionStorage.setItem('tempSessionActive', 'true');
      } else {
        sessionStorage.removeItem('tempSessionActive');
      }

      let firestoreData = null;
      try {
        let userDoc = await getDoc(doc(db, 'servants', res.user.uid));
        if (!userDoc.exists()) {
          userDoc = await getDoc(doc(db, 'users', res.user.uid));
        }
        if (userDoc.exists()) {
          firestoreData = userDoc.data();
        }
      } catch (err) {
        console.warn('Error fetching admin Firestore profile during login:', err);
      }

      const roleNorm = normalizeArabic(firestoreData?.role);
      const isGenAdminUser = !firestoreData ||
                             res.user.uid === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                             String(email).toLowerCase().trim() === 'michealehab123@gmail.com' ||
                             firestoreData?.isGeneralAdmin === true ||
                             roleNorm === 'امين عام' ||
                             roleNorm === 'خادم عام' ||
                             roleNorm === 'عام' ||
                             roleNorm === 'admin';

      const resolvedType = isGenAdminUser ? 'admin' : 'servant';
      localStorage.setItem('activeAccountType', resolvedType);

      const resolvedProfile = {
        ...(firestoreData || {}),
        id: res.user.uid,
        type: resolvedType,
        name: firestoreData?.name || res.user.displayName || email.split('@')[0] || (isGenAdminUser ? 'أمين عام' : 'خادم'),
        photoUrl: firestoreData?.photoUrl || res.user.photoURL || null,
        role: isGenAdminUser ? (firestoreData?.role || 'أمين عام') : (firestoreData?.role || 'خادم'),
        isGeneralAdmin: isGenAdminUser,
        email: email,
        status: firestoreData?.status || 'approved',
        isActive: firestoreData?.isActive !== undefined ? firestoreData.isActive : true
      };

      setServant(resolvedProfile);
      try {
        localStorage.setItem('cachedServantProfile', JSON.stringify(resolvedProfile));
      } catch {}

      if (rememberMe && (isGenAdminUser || (resolvedProfile.status === 'approved' && resolvedProfile.isActive !== false))) {
        saveAccountToMultiList({
          ...resolvedProfile,
          password: password
        });
      }
    }

    return res;
  };

  // Multi-Account Management
  const getSavedAccountsFromStorage = () => {
    try {
      const saved = localStorage.getItem('savedAccounts');
      if (!saved) return [];
      const list = JSON.parse(saved);
      return list.map(acc => {
        if (String(acc.id) === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' || (acc.email && String(acc.email).toLowerCase() === 'michealehab123@gmail.com')) {
          return { ...acc, role: 'أمين عام', type: 'admin' };
        }
        return acc;
      });
    } catch {
      return [];
    }
  };

  const [savedAccountsState, setSavedAccountsState] = useState(getSavedAccountsFromStorage);

  const saveAccountToMultiList = (accData) => {
    if (!accData || !accData.id) return;
    const currentList = getSavedAccountsFromStorage();
    const existing = currentList.find(item => String(item.id) === String(accData.id));
    const filtered = currentList.filter(item => String(item.id) !== String(accData.id));
    const isGenAdminAcc = String(accData.id) === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' || 
                          (accData.email && String(accData.email).toLowerCase() === 'michealehab123@gmail.com') ||
                          accData.type === 'admin';

    let resolvedType = isGenAdminAcc ? 'admin' : (accData.type || 'student');
    let resolvedRole = isGenAdminAcc ? 'أمين عام' : (accData.role || (accData.type === 'student' ? 'مخدوم' : (accData.type === 'parent' ? 'ولي أمر' : 'خادم')));

    const updatedAcc = {
      id: String(accData.id),
      type: resolvedType,
      name: accData.name || (resolvedType === 'parent' ? 'ولي أمر' : 'مستخدم'),
      photoUrl: accData.photoUrl || null,
      role: resolvedRole,
      code: accData.code ? String(accData.code) : (accData.phone ? String(accData.phone) : null),
      phone: accData.phone || existing?.phone || null,
      childrenIds: accData.childrenIds || existing?.childrenIds || [],
      email: accData.email || existing?.email || null,
      password: accData.password || existing?.password || null,
      lastActive: Date.now(),
      rememberMe: true
    };
    const newAccounts = [updatedAcc, ...filtered];
    localStorage.setItem('savedAccounts', JSON.stringify(newAccounts));
    const topExisting = currentList[0];
    const isUnchanged = topExisting &&
      String(topExisting.id) === String(updatedAcc.id) &&
      topExisting.type === updatedAcc.type &&
      topExisting.name === updatedAcc.name &&
      topExisting.photoUrl === updatedAcc.photoUrl &&
      topExisting.role === updatedAcc.role &&
      topExisting.code === updatedAcc.code &&
      topExisting.phone === updatedAcc.phone &&
      topExisting.email === updatedAcc.email &&
      topExisting.password === updatedAcc.password &&
      currentList.length === newAccounts.length;
    if (!isUnchanged) {
      setSavedAccountsState(newAccounts);
    }
  };

  const removeSavedAccount = (accountId) => {
    const currentList = getSavedAccountsFromStorage();
    const filtered = currentList.filter(item => String(item.id) !== String(accountId));
    localStorage.setItem('savedAccounts', JSON.stringify(filtered));
    setSavedAccountsState(filtered);
  };

  // Auto-sync current remembered profile to savedAccounts
  useEffect(() => {
    const isRemembered = localStorage.getItem('rememberMe') === 'true';
    if (!isRemembered) return;

    if (student) {
      saveAccountToMultiList({
        id: student.id,
        type: 'student',
        name: student.name,
        photoUrl: student.photoUrl,
        role: 'مخدوم',
        code: student.code || student.id,
        password: student.password
      });
    } else if (parent) {
      saveAccountToMultiList({
        id: parent.id,
        type: 'parent',
        name: parent.name || 'ولي أمر',
        photoUrl: parent.photoUrl || null,
        role: 'ولي أمر',
        phone: parent.phone || parent.id,
        code: parent.phone || parent.id,
        childrenIds: parent.childrenIds || [],
        password: parent.password
      });
    } else if (servant) {
      const roleNorm = normalizeArabic(servant.role);
      const isGenAdminUser = servant.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                             servant.isGeneralAdmin === true ||
                             roleNorm === 'امين عام' ||
                             roleNorm === 'خادم عام' ||
                             roleNorm === 'عام';
      saveAccountToMultiList({
        id: servant.id,
        type: isGenAdminUser ? 'admin' : 'servant',
        name: servant.name || servant.displayName || (isGenAdminUser ? 'أمين عام الخدمة' : 'خادم'),
        photoUrl: servant.photoUrl || servant.photoURL || null,
        role: isGenAdminUser ? 'أمين عام' : (servant.role || 'خادم'),
        code: servant.code || servant.id,
        password: servant.password
      });
    } else if (user) {
      saveAccountToMultiList({
        id: user.uid,
        type: 'admin',
        name: user.displayName || user.email?.split('@')[0] || 'أمين عام',
        photoUrl: user.photoURL || null,
        role: 'أمين عام',
        email: user.email
      });
    }
  }, [student, parent, servant, user]);

  const switchAccount = async (targetAccount) => {
    if (!targetAccount || !targetAccount.id) return;
    setLoading(true);

    // تنظيف وحذف توكن الإشعارات من الحساب السابق أولاً قبل التبديل
    await performPurge();

    // Set persistence flag
    localStorage.setItem('rememberMe', 'true');

    if (targetAccount.type === 'student') {
      localStorage.setItem('activeAccountType', 'student');
      localStorage.removeItem('servantId');
      localStorage.removeItem('parentId');
      localStorage.removeItem('studentLastPasswordUpdate');
      localStorage.removeItem('studentLastPasswordUpdateId');
      localStorage.setItem('studentId', targetAccount.id);
      setServant(null);
      setServantIdState(null);
      setParent(null);
      setParentIdState(null);
      setUser(null);
      setStudentId(targetAccount.id);
      await signOut(auth).catch(() => {});
      window.location.href = '/student/dashboard';
    } else if (targetAccount.type === 'parent') {
      localStorage.setItem('activeAccountType', 'parent');
      localStorage.removeItem('servantId');
      localStorage.removeItem('studentId');
      localStorage.removeItem('studentLastPasswordUpdate');
      localStorage.removeItem('studentLastPasswordUpdateId');
      localStorage.setItem('parentId', targetAccount.id);
      try {
        localStorage.setItem('cachedParentProfile', JSON.stringify(targetAccount));
      } catch {}
      setServant(null);
      setServantIdState(null);
      setStudent(null);
      setStudentId(null);
      setUser(null);
      setParent(targetAccount);
      setParentIdState(targetAccount.id);
      await signOut(auth).catch(() => {});
      window.location.href = '/parent/dashboard';
    } else if (targetAccount.type === 'servant') {
      localStorage.setItem('activeAccountType', 'servant');
      localStorage.removeItem('studentId');
      localStorage.removeItem('parentId');
      localStorage.removeItem('studentLastPasswordUpdate');
      localStorage.removeItem('studentLastPasswordUpdateId');
      localStorage.setItem('servantId', targetAccount.id);
      setStudent(null);
      setStudentId(null);
      setParent(null);
      setParentIdState(null);
      setUser(null);
      setServantIdState(targetAccount.id);
      await signOut(auth).catch(() => {});
      
      const roleNorm = targetAccount.role ? normalizeArabic(targetAccount.role) : '';
      if (roleNorm === 'امين عام' || roleNorm === 'خادم عام' || roleNorm === 'عام') {
        window.location.href = '/admin';
      } else {
        window.location.href = '/servant/dashboard';
      }
    } else if (targetAccount.type === 'admin') {
      localStorage.setItem('activeAccountType', 'admin');
      localStorage.removeItem('studentId');
      localStorage.removeItem('parentId');
      localStorage.removeItem('studentLastPasswordUpdate');
      localStorage.removeItem('studentLastPasswordUpdateId');

      const adminProfile = {
        id: targetAccount.id,
        type: 'admin',
        name: targetAccount.name || 'أمين عام',
        photoUrl: targetAccount.photoUrl || null,
        role: 'أمين عام',
        isGeneralAdmin: true,
        email: targetAccount.email || null,
        code: targetAccount.code || targetAccount.id,
        status: 'approved',
        isActive: true
      };

      if (targetAccount.id) {
        localStorage.setItem('servantId', targetAccount.id);
        setServantIdState(targetAccount.id);
      }
      setServant(adminProfile);
      try {
        localStorage.setItem('cachedServantProfile', JSON.stringify(adminProfile));
      } catch {}

      setStudent(null);
      setStudentId(null);
      setParent(null);
      setParentIdState(null);

      // If email and password are provided and online, execute Firebase Auth login:
      if (targetAccount.email && targetAccount.password && navigator.onLine) {
        try {
          await login(targetAccount.email, targetAccount.password, true);
          window.location.href = '/admin';
          return;
        } catch (e) {
          console.error("Failed to auto sign in admin account with credentials", e);
          // Re-restore cached admin state in case login() called performPurge() and failed
          localStorage.setItem('activeAccountType', 'admin');
          localStorage.setItem('rememberMe', 'true');
          localStorage.setItem('servantId', targetAccount.id);
          try {
            localStorage.setItem('cachedServantProfile', JSON.stringify(adminProfile));
          } catch {}
          setServant(adminProfile);
          setServantIdState(targetAccount.id);
        }
      }

      window.location.href = '/admin';
    }
  };

  const updateProfilePhoto = async (newPhotoUrl) => {
    try {
      if (studentId) {
        await updateDoc(doc(db, 'students', studentId), { photoUrl: newPhotoUrl });
        setStudent(prev => prev ? { ...prev, photoUrl: newPhotoUrl } : prev);
      } else if (servantIdState) {
        await updateDoc(doc(db, 'servants', servantIdState), { photoUrl: newPhotoUrl });
        setServant(prev => prev ? { ...prev, photoUrl: newPhotoUrl } : prev);
      } else if (user?.uid) {
        await updateDoc(doc(db, 'servants', user.uid), { photoUrl: newPhotoUrl }).catch(() => {});
        await updateDoc(doc(db, 'users', user.uid), { photoUrl: newPhotoUrl }).catch(() => {});
        setServant(prev => prev ? { ...prev, photoUrl: newPhotoUrl } : prev);
      }

      // Also update photoUrl in savedAccounts list in storage
      const activeId = studentId || servantIdState || parentIdState || user?.uid;
      if (activeId) {
        const currentList = getSavedAccountsFromStorage();
        const updatedList = currentList.map(acc => {
          if (String(acc.id) === String(activeId)) {
            return { ...acc, photoUrl: newPhotoUrl };
          }
          return acc;
        });
        localStorage.setItem('savedAccounts', JSON.stringify(updatedList));
        setSavedAccountsState(updatedList);
      }
    } catch (err) {
      console.error("Error updating profile photo:", err);
      throw err;
    }
  };

  const logout = async (autoSwitchToNext = true) => {
    const currentActiveId = studentId || servantIdState || parentIdState || user?.uid;
    const isRemembered = localStorage.getItem('rememberMe') === 'true';

    // Perform session purge
    await performPurge();

    // If current account was NOT remembered, remove it from savedAccounts
    if (!isRemembered && currentActiveId) {
      removeSavedAccount(currentActiveId);
    }

    if (autoSwitchToNext) {
      // Check if there are remaining saved accounts
      const remaining = getSavedAccountsFromStorage();
      const otherAccounts = remaining.filter(a => String(a.id) !== String(currentActiveId));

      if (otherAccounts.length > 0) {
        // Auto-switch to the next saved account!
        const nextAccount = otherAccounts[0];
        await switchAccount(nextAccount);
      } else {
        // No other saved accounts, redirect to login page
        window.location.href = '/login';
      }
    }
  };

  const setStudentSession = async (id, lastUpdate, rememberMe = false) => {
    // Clean up first to ensure fresh state
    localStorage.removeItem('servantId');
    localStorage.removeItem('parentId');
    localStorage.setItem('activeAccountType', 'student');
    setServantIdState(null);
    setServant(null);
    setParentIdState(null);
    setParent(null);

    localStorage.setItem('rememberMe', rememberMe ? 'true' : 'false');
    if (rememberMe) {
      localStorage.setItem('studentId', id);
      if (lastUpdate) {
        localStorage.setItem('studentLastPasswordUpdate', String(lastUpdate));
        localStorage.setItem('studentLastPasswordUpdateId', id);
      }
      sessionStorage.removeItem('tempSessionActive');
    } else {
      localStorage.setItem('studentId', id);
      if (lastUpdate) {
        localStorage.setItem('studentLastPasswordUpdate', String(lastUpdate));
        localStorage.setItem('studentLastPasswordUpdateId', id);
      }
      sessionStorage.setItem('tempSessionActive', 'true');
    }
    setStudentId(id);
  };

  const setParentSession = async (parentPhone, password, rememberMe = false, childrenList = []) => {
    localStorage.removeItem('servantId');
    localStorage.removeItem('studentId');
    localStorage.setItem('activeAccountType', 'parent');
    setServantIdState(null);
    setServant(null);
    setStudentId(null);
    setStudent(null);
    setUser(null);

    const childrenNames = (childrenList || []).map(c => c.name ? c.name.split(' ')[0] : 'ابن').join(' و ');
    const parentObj = {
      id: String(parentPhone),
      phone: String(parentPhone),
      type: 'parent',
      role: 'ولي أمر',
      name: childrenNames ? `ولي أمر (${childrenNames})` : 'ولي أمر',
      childrenIds: (childrenList || []).map(c => c.id),
      children: childrenList || [],
      password: password,
      rememberMe: Boolean(rememberMe)
    };

    localStorage.setItem('rememberMe', rememberMe ? 'true' : 'false');
    localStorage.setItem('parentId', String(parentPhone));
    try {
      localStorage.setItem('cachedParentProfile', JSON.stringify(parentObj));
    } catch {}

    if (rememberMe) {
      sessionStorage.removeItem('tempSessionActive');
      saveAccountToMultiList(parentObj);
    } else {
      sessionStorage.setItem('tempSessionActive', 'true');
    }

    setParent(parentObj);
    setParentIdState(String(parentPhone));
  };

  const setServantSession = (id, rememberMe = false) => {
    localStorage.removeItem('studentId');
    localStorage.removeItem('parentId');
    localStorage.removeItem('studentLastPasswordUpdate');
    localStorage.removeItem('studentLastPasswordUpdateId');
    localStorage.setItem('activeAccountType', 'servant');
    setStudentId(null);
    setStudent(null);
    setParentIdState(null);
    setParent(null);

    localStorage.setItem('rememberMe', rememberMe ? 'true' : 'false');
    if (rememberMe) {
      localStorage.setItem('servantId', id);
      sessionStorage.removeItem('tempSessionActive');
    } else {
      localStorage.setItem('servantId', id);
      sessionStorage.setItem('tempSessionActive', 'true');
    }
    setServantIdState(id);
  };

  const loginServantByCode = async (servantData, rememberMe = false) => {
    const id = servantData.id;
    await performPurge();
    const roleNorm = normalizeArabic(servantData.role);
    const isGenAdminUser = id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                           servantData.isGeneralAdmin === true ||
                           servantData.type === 'admin' ||
                           roleNorm === 'امين عام' ||
                           roleNorm === 'خادم عام' ||
                           roleNorm === 'عام' ||
                           roleNorm === 'admin';
    localStorage.setItem('activeAccountType', isGenAdminUser ? 'admin' : 'servant');

    localStorage.setItem('rememberMe', rememberMe ? 'true' : 'false');
    localStorage.setItem('servantId', id);
    if (rememberMe) {
      sessionStorage.removeItem('tempSessionActive');
    } else {
      sessionStorage.setItem('tempSessionActive', 'true');
    }
    try {
      localStorage.setItem('cachedServantProfile', JSON.stringify(servantData));
    } catch {}
    setStudentId(null);
    setStudent(null);
    setParentIdState(null);
    setParent(null);
    setServant(servantData);          
    setServantIdState(id);            
  };

  // تجميع وحصاد الفصول المصرحة لأمين المرحلة أو خادم الفصل ديناميكياً بدون تسريب
  const authorizedClasses = useMemo(() => {
    if (!servant) return [];
    
    const parseField = (field) => {
      if (!field) return [];
      if (Array.isArray(field)) {
        return field.flatMap(item => typeof item === 'string' ? item.split(',').map(c => c.trim()) : [item]);
      }
      if (typeof field === 'string') {
        return field.split(',').map(c => c.trim());
      }
      return [field];
    };

    const classesFromMyClasses = parseField(servant.myClasses);
    const classesFromManaged = parseField(servant.managedClasses);
    const classesFromAssignedClasses = parseField(servant.assignedClasses);
    const classesFromAssignedClass = servant.assignedClass ? [servant.assignedClass] : [];

    const all = [
      ...classesFromMyClasses,
      ...classesFromManaged,
      ...classesFromAssignedClasses,
      ...classesFromAssignedClass
    ];

    const result = [...new Set(all.filter(Boolean))];

    if (result.length === 0) {
      const roleNorm = servant.role ? normalizeArabic(servant.role) : '';
      if (roleNorm.includes('مرحله')) {
        const rawStage = servant.assignedStage || servant.grade || '';
        const STAGE_CLASS_MAP = {
          'ابتدائي': ['حضانة/ملائكة', 'أولى ابتدائى', 'ثانية ابتدائى', 'ثالثة ابتدائى', 'رابعة ابتدائى', 'خامسة ابتدائى', 'سادسة ابتدائي'],
          'اعدادي': ['اولي اعدادي', 'تانيه اعدادي', 'تالته اعدادي'],
          'ثانوي': ['اولي ثانوي', 'تانيه ثانوي', 'تالته ثانوي']
        };
        const stages = [];
        if (Array.isArray(servant.assignedStages) && servant.assignedStages.length > 0) {
          stages.push(...servant.assignedStages);
        } else {
          if (rawStage.includes('ابتدائي') || rawStage.includes('ابتدائى')) stages.push('ابتدائي');
          if (rawStage.includes('اعدادي') || rawStage.includes('اعدادى')) stages.push('اعدادي');
          if (rawStage.includes('ثانوي') || rawStage.includes('ثانوى')) stages.push('ثانوي');
        }
        const matchedClasses = stages.flatMap(st => STAGE_CLASS_MAP[st] || []);
        if (matchedClasses.length > 0) {
          return [...new Set(matchedClasses)];
        }
      }
    }

    return result;
  }, [servant]);

  // حساب الرتب بشكل معزول وصارم تماماً
  const roleNorm = servant?.role ? normalizeArabic(servant.role) : '';
  
  // الخادم العام هو فقط من يملك رتبة أمين عام أو خادم عام، أو لديه حقل isGeneralAdmin، أو معرف SWyYts3l9Tc79IyzCOIFud8aOXn1، أو مسجل بإيميل الأدمن العام
  const isGeneralAdmin = (!!servant && (
    servant.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
    servant.isGeneralAdmin === true ||
    servant.type === 'admin' ||
    roleNorm === 'امين عام' ||
    roleNorm === 'خادم عام' ||
    roleNorm === 'عام' ||
    roleNorm === 'admin'
  )) || (!!user && (
    user.uid === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
    roleNorm === 'امين عام' || 
    roleNorm === 'خادم عام' || 
    roleNorm === 'عام' || 
    roleNorm === 'admin' ||
    servant?.isGeneralAdmin === true ||
    (user.email && user.email.toLowerCase() === 'michealehab123@gmail.com')
  ));
  
  // رتبة أمين المرحلة مستقلة بذاتها ومغلقة على نطاقها
  const isStageServant = !!servant && roleNorm.includes('مرحله') && !isGeneralAdmin;
  
  // رتبة خادم الفصل
  const isClassServant = !!servant && (roleNorm.includes('فصل') || roleNorm.includes('خادم')) && !isStageServant && !isGeneralAdmin;

  const currentAccount = useMemo(() => {
    if (student) {
      return {
        id: student.id,
        type: 'student',
        name: student.name || 'مخدوم',
        photoUrl: student.photoUrl || null,
        role: 'مخدوم',
        code: student.code || student.id
      };
    }
    if (parent) {
      return {
        id: parent.id,
        type: 'parent',
        name: parent.name || 'ولي أمر',
        photoUrl: parent.photoUrl || null,
        role: 'ولي أمر',
        phone: parent.phone || parent.id,
        code: parent.phone || parent.id,
        children: parent.children || []
      };
    }
    if (servant) {
      const roleNorm = normalizeArabic(servant.role);
      const isGenAdminUser = servant.id === 'SWyYts3l9Tc79IyzCOIFud8aOXn1' ||
                             servant.isGeneralAdmin === true ||
                             roleNorm === 'امين عام' ||
                             roleNorm === 'خادم عام' ||
                             roleNorm === 'عام' ||
                             (user?.email && user.email.toLowerCase() === 'michealehab123@gmail.com');
      return {
        id: servant.id,
        type: isGenAdminUser ? 'admin' : 'servant',
        name: servant.name || servant.displayName || (isGenAdminUser ? 'أمين عام الخدمة' : 'خادم'),
        photoUrl: servant.photoUrl || servant.photoURL || null,
        role: isGenAdminUser ? 'أمين عام' : (servant.role || 'خادم'),
        code: servant.code || servant.id,
        email: user?.email || servant.email || null
      };
    }
    if (user) {
      return {
        id: user.uid,
        type: 'admin',
        name: user.displayName || user.email?.split('@')[0] || 'أمين عام',
        photoUrl: user.photoURL || null,
        role: 'أمين عام',
        email: user.email
      };
    }
    return null;
  }, [student, parent, servant, user]);

  const refreshPageLocks = async () => {
    try {
      const docRef = doc(db, 'settings', 'page_locks');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setPageLocks(docSnap.data() || {});
      } else {
        setPageLocks({});
      }
    } catch (err) {
      console.error("Error refreshing page locks:", err);
    }
  };

  const value = {
    user,
    servant,
    student,
    studentId,
    parent,
    parentId: parentIdState,
    currentAccount,
    savedAccounts: savedAccountsState,
    switchAccount,
    removeSavedAccount,
    updateProfilePhoto,
    storeVisible,
    storeEnabled,
    storeSchedule,
    authorizedClasses,
    isGeneralAdmin,
    isStageServant,
    isClassServant,
    isServant: isStageServant || isClassServant || (!!servantIdState && !user),
    isStudent: !!studentId && !user && !servantIdState && !servant && !parentIdState,
    isParent: !!parentIdState && !user && !servantIdState && !studentId,
    isAdmin: isGeneralAdmin, // التوافق مع الكود القديم دون تداخل صلاحيات
    performPurge,
    login,
    logout,
    setStudentSession,
    setParentSession,
    setServantSession,
    loginServantByCode,
    pageLocks,
    refreshPageLocks,
    appSettings,
    refreshAppSettings,
    loading: loading || servant === undefined // حارس تحميل يمنع الـ Race Condition
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
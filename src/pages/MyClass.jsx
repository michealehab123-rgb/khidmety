import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function MyClass() {
    const { isGeneralAdmin, isServant, loading } = useAuth();

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 dark:border-blue-400"></div>
                <p className="text-lg font-medium text-slate-500 dark:text-slate-400">جاري التحميل...</p>
            </div>
        );
    }

    if (!isGeneralAdmin && !isServant) {
        return <Navigate to="/admin/login" replace />;
    }

    if (isGeneralAdmin) {
        return <Navigate to="/admin" replace />;
    }

    return <Navigate to="/servant/dashboard" replace />;
}

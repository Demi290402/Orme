import { useState, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { checkAuthSession, getCachedCurrentUser } from '@/lib/data';
import { isOnline } from '@/lib/offline';
import { User } from '@/types';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
    const location = useLocation();
    const [user, setUser] = useState<User | null>(() => (!isOnline() ? getCachedCurrentUser() : null));
    const [isLoading, setIsLoading] = useState(true);
    const [isSessionExpired, setIsSessionExpired] = useState(false);

    useEffect(() => {
        let isMounted = true;
        const verify = async () => {
            try {
                const authStatus = await checkAuthSession();
                if (!isMounted) return;
                if (authStatus.isExpired) {
                    setIsSessionExpired(true);
                    setUser(null);
                } else if (authStatus.isAuthenticated && authStatus.user) {
                    setUser(authStatus.user);
                    setIsSessionExpired(false);
                } else {
                    setUser(null);
                    setIsSessionExpired(false);
                }
            } catch {
                if (isMounted) {
                    setUser(null);
                }
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        verify();
        return () => {
            isMounted = false;
        };
    }, [location.pathname]);

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-scout-beige-light dark:bg-gray-900">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-scout-green" />
            </div>
        );
    }

    if (isSessionExpired) {
        const fullTarget = location.pathname + location.search + location.hash;
        return (
            <Navigate
                to={`/login?expired=true&redirect=${encodeURIComponent(fullTarget)}`}
                state={{ expired: true, from: location }}
                replace
            />
        );
    }

    if (!user) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    return <>{children}</>;
}

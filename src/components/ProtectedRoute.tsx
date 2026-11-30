import { useState, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { getUser, getCachedCurrentUser, checkAuthSession } from '@/lib/data';
import { isOnline } from '@/lib/offline';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
    const location = useLocation();
    const [user, setUser] = useState<any>(() => getCachedCurrentUser());
    const [isLoading, setIsLoading] = useState(() => !getCachedCurrentUser());
    const [isSessionExpired, setIsSessionExpired] = useState(false);

    useEffect(() => {
        let isMounted = true;
        const checkUser = async () => {
            try {
                if (isOnline()) {
                    const authStatus = await checkAuthSession();
                    if (authStatus.isExpired) {
                        if (isMounted) {
                            setIsSessionExpired(true);
                            setIsLoading(false);
                        }
                        return;
                    }
                }

                const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
                const u = await Promise.race([getUser(), timeoutPromise]);
                if (isMounted) {
                    if (u) setUser(u);
                    setIsLoading(false);
                }
            } catch {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        };

        checkUser();
        return () => { isMounted = false; };
    }, []);

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-scout-beige-light">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-scout-green"></div>
            </div>
        );
    }

    if (isSessionExpired) {
        return (
            <Navigate 
                to={`/login?expired=true&redirect=${encodeURIComponent(location.pathname + location.search)}`} 
                state={{ email: user?.email, expired: true, from: location }} 
                replace 
            />
        );
    }

    if (!user) {
        // Redirect to login, but save the attempted location
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    return <>{children}</>;
}

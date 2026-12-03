import React, { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { loginUser, LoginError } from '@/lib/data';
import { sanitizeInternalRedirect } from '@/lib/sanitize';
import Logo from '@/components/Logo';

export default function Login() {
    const navigate = useNavigate();
    const location = useLocation();
    const [email, setEmail] = useState(() => {
        return (location.state as any)?.email || new URLSearchParams(location.search).get('email') || '';
    });
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const isExpiredSession =
        (location.state as any)?.expired || new URLSearchParams(location.search).get('expired') === 'true';

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setSubmitting(true);

        try {
            const user = await loginUser(email, password);

            if (user) {
                const stateFrom = (location.state as any)?.from;
                const fullFrom = stateFrom
                    ? `${stateFrom.pathname || ''}${stateFrom.search || ''}${stateFrom.hash || ''}`
                    : '';
                const queryRedirect = new URLSearchParams(location.search).get('redirect') || '';
                const target = sanitizeInternalRedirect(fullFrom || queryRedirect || '/');
                navigate(target, { replace: true });
            } else {
                setError('Email o password non validi.');
            }
        } catch (err) {
            if (err instanceof LoginError) {
                setError(err.message);
            } else {
                setError('Servizio temporaneamente non disponibile. Riprova tra poco.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-scout-beige-light dark:bg-gray-900 p-4">
            <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl w-full max-w-md border border-gray-100 dark:border-gray-700">
                <div className="flex justify-center mb-6">
                    <Logo className="h-24 w-auto" />
                </div>

                <h1 className="text-2xl font-bold text-center text-scout-brown dark:text-amber-400 mb-2">
                    Benvenuto in Orme
                </h1>
                <p className="text-center text-gray-500 dark:text-gray-400 mb-8">Accedi per lasciare il tuo segno.</p>

                {isExpiredSession && !error && (
                    <div className="bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200 p-3 rounded-lg mb-4 text-center text-xs font-semibold border border-amber-200 dark:border-amber-800">
                        La sessione di accesso era scaduta su questo dispositivo. Inserisci la tua password per rinnovarla.
                    </div>
                )}

                {error && (
                    <div
                        role="alert"
                        className="bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 p-3 rounded-lg mb-4 text-center text-sm font-bold border border-red-100 dark:border-red-800"
                    >
                        {error}
                    </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">Email</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            className="w-full p-3 rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white outline-none focus:ring-2 focus:ring-scout-green dark:placeholder-gray-400"
                            placeholder="nome@scout.it"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">Password</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            className="w-full p-3 rounded-xl border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white outline-none focus:ring-2 focus:ring-scout-green dark:placeholder-gray-400"
                            placeholder="••••••••"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full bg-scout-green text-white font-bold py-3 rounded-xl shadow-md hover:bg-scout-green-dark transition-colors disabled:opacity-60 cursor-pointer"
                    >
                        {submitting ? 'Accesso in corso...' : 'Accedi'}
                    </button>
                </form>

                <p className="text-center mt-6 text-sm text-gray-500 dark:text-gray-400">
                    Non hai un account?{' '}
                    <Link to="/register" className="text-scout-brown dark:text-amber-400 font-bold hover:underline">
                        Registrati
                    </Link>
                </p>
            </div>
        </div>
    );
}

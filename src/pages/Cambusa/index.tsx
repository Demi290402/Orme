import { Route, Routes, Navigate } from 'react-router-dom';
import './cambusa.css';
import { CambusaLanding } from './CambusaLanding';
import { CambusaWizard } from './CambusaWizard';
import { CambusaPlanShell } from './CambusaPlanShell';

export default function CambusaPage() {
    return (
        <Routes>
            <Route index element={<CambusaLanding />} />
            <Route path="nuova" element={<CambusaWizard />} />
            <Route path=":id/modifica" element={<CambusaWizard />} />
            <Route path=":id/menu" element={<CambusaPlanShell activeTab="menu" />} />
            <Route path=":id/spesa" element={<CambusaPlanShell activeTab="spesa" />} />
            <Route path=":id/campo" element={<CambusaPlanShell activeTab="campo" />} />
            <Route path=":id" element={<Navigate to="menu" replace />} />
            <Route path="*" element={<Navigate to="/cambusa" replace />} />
        </Routes>
    );
}

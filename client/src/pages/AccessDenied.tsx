import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
export const AccessDenied: React.FC = () => <section className="max-w-lg mx-auto p-8 my-12 text-center">
    <ShieldAlert className="w-14 h-14 text-amber-400 mx-auto mb-5" />
    <h1 className="text-2xl font-bold">Tidak punya akses</h1>
    <p className="text-slate-400 mt-3">Anda tidak memiliki izin untuk membuka halaman ini. Hubungi administrator jika akses diperlukan.</p>
    <Link className="inline-block rounded-xl px-5 py-3 bg-teal-600 text-white mt-6" to="/profile">Buka profil</Link>
</section>;

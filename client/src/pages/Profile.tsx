import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
export const Profile: React.FC = () => {
    const { user } = useAuth();
    return <section className="max-w-3xl mx-auto p-6 sm:p-10 space-y-6 break-words">
  <div><p className="text-sm text-teal-600 dark:text-teal-400 font-semibold">System-QGate</p><h1 className="text-2xl font-bold mt-2">Profil saya</h1><p className="text-slate-500 mt-2">Informasi akun dan akses Anda.</p></div>
  <dl className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
   <div><dt className="text-sm text-slate-500">Nama</dt><dd className="font-semibold">{user?.name}</dd></div>
   <div><dt className="text-sm text-slate-500">Username</dt><dd>{user?.username}</dd></div>
   <div><dt className="text-sm text-slate-500">Role</dt><dd>{user?.role_name}</dd></div>
  </dl>
  {user?.menus?.length ? <div className="flex flex-wrap gap-3">{user.menus.map(menu => <Link key={menu.key} to={menu.route} className="rounded-xl border border-teal-600 px-4 py-2 text-sm text-teal-700 dark:text-teal-300 focus-visible:outline focus-visible:outline-2">{menu.label}</Link>)}</div> : <p role="status" className="text-slate-500">Belum ada menu yang tersedia untuk role Anda. Hubungi administrator untuk mendapatkan akses.</p>}
 </section>;
};

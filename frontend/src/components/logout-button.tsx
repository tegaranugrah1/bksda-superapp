"use client";

import { useState } from "react";
import { LogOut, AlertTriangle, X } from "lucide-react";
import { api } from "@/lib/api";
import { authStore } from "@/lib/auth-store";

export function LogoutButton({ collapsed = false }: { collapsed?: boolean } = {}) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleLogout = async () => {
    try {
      setIsLoading(true);
      await api.post("/logout").catch(() => {});
    } catch {
      // Ignore network or token expiration errors on logout
    } finally {
      // Sapu bersih data lokal (Cookie & LocalStorage)
      authStore.logout();
      setIsLoading(false);
      setShowConfirm(false);
      
      // Gunakan window.location agar seluruh state React ter-reset total (Cleanest Logout)
      window.location.href = "/login";
    }
  };

  return (
    <>
      {/* 1. Tombol Keluar */}
      <button
        type="button"
        onClick={() => setShowConfirm(true)}
        aria-label="Keluar Sistem"
        title={collapsed ? "Keluar Sistem" : undefined}
        className={
          collapsed
            ? "flex items-center justify-center min-h-11 min-w-11 p-2.5 mx-auto rounded-2xl font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors duration-200 group"
            : "flex items-center justify-start gap-3 min-h-11 px-4 py-3 w-full rounded-2xl font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors duration-200 group"
        }
      >
        <LogOut aria-hidden="true" className="w-5 h-5 shrink-0 transition-transform group-hover:-translate-x-1" />
        {!collapsed && <span>Keluar Sistem</span>}
      </button>

      {/* 2. Modal Konfirmasi */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">

          {/* Kotak Putih Modal */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl w-full max-w-sm p-6 relative animate-in zoom-in-95 duration-200">

            {/* Tombol Tutup (X) */}
            <button
              type="button"
              aria-label="Tutup dialog"
              onClick={() => !isLoading && setShowConfirm(false)}
              className="absolute top-4 right-4 min-h-11 min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 transition-colors"
              disabled={isLoading}
            >
              <X aria-hidden="true" className="w-4 h-4" />
            </button>

            {/* Ikon Peringatan Elegan */}
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-500/20 flex items-center justify-center mb-4 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-lg font-bold text-zinc-900 dark:text-white mb-2">Konfirmasi Keluar</h3>
            <p className="text-zinc-500 dark:text-zinc-400 text-sm mb-6">
              Apakah Anda yakin ingin keluar dari SuperApp? Sesi Anda akan diakhiri.
            </p>

            {/* Area Tombol Konfirmasi */}
            <div className="flex gap-3">
              <button
                onClick={() => setShowConfirm(false)}
                disabled={isLoading}
                className="flex-1 px-4 py-2.5 rounded-xl font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
              >
                Batal
              </button>

              <button
                onClick={handleLogout}
                disabled={isLoading}
                className="flex-1 px-4 py-2.5 rounded-xl font-semibold bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/20 transition-colors flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-wait"
              >
                {isLoading ? (
                  // Efek Loading Muter (Spin)
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  "Ya, Keluar"
                )}
              </button>
            </div>

          </div>
        </div>
      )}
    </>
  );
}

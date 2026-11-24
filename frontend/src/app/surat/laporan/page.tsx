"use client";

import { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function RedirectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const qs = searchParams.toString();
    const destination = qs ? `/surat/keluar/dinas?${qs}` : "/surat/keluar/dinas";
    router.replace(destination);
  }, [router, searchParams]);

  return (
    <div className="psr-ui min-h-[40vh] flex items-center justify-center p-8 text-center text-xs text-[var(--ds-fg-muted)]">
      Mengalihkan ke Buat Surat Dinas...
    </div>
  );
}

export default function LaporanRedirectPage() {
  return (
    <Suspense fallback={<div className="psr-ui p-8 text-center text-xs text-[var(--ds-fg-muted)]">Memuat...</div>}>
      <RedirectContent />
    </Suspense>
  );
}

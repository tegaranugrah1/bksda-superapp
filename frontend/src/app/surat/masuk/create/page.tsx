"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { LembarDisposisiForm } from "../../_components/LembarDisposisiForm";
import { api } from "@/lib/api";
import type { SuratMasuk } from "../../_lib/surat-types";

function EditSuratMasukContent() {
  const searchParams = useSearchParams();
  const idParam = searchParams.get("id");

  // Fetch initial data from server if editing
  const { data: initialData, isLoading } = useQuery<SuratMasuk | undefined>({
    queryKey: ["surat-masuk-detail", idParam],
    queryFn: async () => {
      if (!idParam) return undefined;
      const res = await api.get(`/surat-masuk/${idParam}`);
      return res.data?.data;
    },
    enabled: !!idParam,
  });

  // Fetch next agenda number if creating new
  const { data: nextAgendaData } = useQuery<{ next_agenda: string; year: number }>({
    queryKey: ["surat-masuk-next-agenda"],
    queryFn: async () => {
      const res = await api.get("/surat-masuk/next-agenda");
      return res.data;
    },
    enabled: !idParam,
  });

  if (idParam && isLoading) {
    return (
      <div className="psr-ui p-12 text-center text-xs font-semibold text-[var(--ds-fg-muted)] flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--ds-accent-fg)]" />
        Memuat data surat masuk untuk diedit...
      </div>
    );
  }

  const populatedInitialData: Partial<SuratMasuk> | undefined = initialData
    ? initialData
    : nextAgendaData?.next_agenda
    ? { no_agenda: nextAgendaData.next_agenda }
    : undefined;

  return (
    <div className="psr-ui w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)]">
      <PageHeader
        title={idParam ? "Edit Surat Masuk & Lembar Disposisi" : "Input Surat Masuk Baru & Lembar Disposisi"}
        description="Form Lembar Disposisi presisi BKSDA KALTIM (Ukuran Kertas Letter dibagi 2)."
        actions={
          <Button
            asChild
            variant="outline"
            className="kpg-secondary h-10 px-4 text-xs font-semibold rounded-lg gap-2"
          >
            <Link href="/surat/masuk" aria-label="Kembali ke Agenda Surat Masuk">
              <ArrowLeft className="h-4 w-4" />
              Daftar Agenda Masuk
            </Link>
          </Button>
        }
      />

      {/* Lembar Disposisi Form */}
      <LembarDisposisiForm
        key={initialData?.id || nextAgendaData?.next_agenda || "new"}
        initialData={populatedInitialData}
      />
    </div>
  );
}

export default function CreateSuratMasukPage() {
  return (
    <Suspense
      fallback={
        <div className="psr-ui p-6 text-xs text-[var(--ds-fg-muted)] flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--ds-accent-fg)]" />
          Memuat...
        </div>
      }
    >
      <EditSuratMasukContent />
    </Suspense>
  );
}

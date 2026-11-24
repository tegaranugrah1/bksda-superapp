"use client";

import { useState } from "react";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Send, Loader2, PackageMinus, CheckCircle2, AlertOctagon } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";

interface IOffice {
  id: string;
  nama_kantor: string;
}

interface IItem {
  id: string;
  nama_barang: string;
}

interface IEmployee {
  id: string;
  nama_lengkap: string;
  nip: string;
}

export default function StockOutPage() {
  const queryClient = useQueryClient();
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [form, setForm] = useState({
    office_id: "",
    item_id: "",
    employee_id: "",
    quantity: "",
    keterangan: "",
  });

  const { data: offices } = useQuery<IOffice[]>({
    queryKey: ["offices-dropdown"],
    queryFn: async () => (await api.get("/inventory/offices")).data.data,
  });

  const { data: items } = useQuery<IItem[]>({
    queryKey: ["items-dropdown"],
    queryFn: async () => (await api.get("/inventory/items")).data.data,
  });

  const { data: employees } = useQuery<IEmployee[]>({
    queryKey: ["employees-dropdown"],
    queryFn: async () => (await api.get("/kepegawaian/employees")).data.data,
  });

  const mutation = useMutation({
    mutationFn: async (payload: typeof form) => {
      setErrorMessage(null);
      const res = await api.post("/inventory/stock/out", {
        ...payload,
        quantity: Number(payload.quantity),
      });
      return res.data;
    },
    onSuccess: () => {
      setIsSuccess(true);
      setForm({
        office_id: "",
        item_id: "",
        employee_id: "",
        quantity: "",
        keterangan: "",
      });
      queryClient.invalidateQueries({ queryKey: ["inventory-stats"] });
      setTimeout(() => setIsSuccess(false), 4000);
    },
    onError: (error: { response?: { data?: { message?: string; error?: string } } }) => {
      const serverMessage =
        error.response?.data?.message || error.response?.data?.error;
      setErrorMessage(
        serverMessage || "Terjadi kesalahan fatal. Sistem menolak mengurangi saldo."
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.office_id || !form.item_id || !form.employee_id || !form.quantity) {
      return setErrorMessage(
        "Kantor, Barang, Nama Pegawai, dan Jumlah mutlak harus diisi!"
      );
    }
    mutation.mutate(form);
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div className="max-w-4xl space-y-5">
        <PageHeader
          title="Distribusi Keluar"
          description="Serahkan fisik barang logistik kepada pegawai yang membutuhkan."
        />

        {isSuccess && (
          <div
            role="status"
            className="p-4 bg-[var(--ds-status-success-bg)] border border-[var(--ds-status-success-border)] rounded-xl flex items-center gap-3 text-[var(--ds-status-success-fg)]"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <div>
              <p className="font-semibold text-sm">Distribusi Sah!</p>
              <p className="text-xs text-[var(--ds-fg-secondary)]">
                Barang telah berhasil berpindah tangan dan saldo sistem sukses dipotong.
              </p>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-4 bg-[var(--ds-status-danger-bg)] border border-[var(--ds-status-danger-border)] rounded-xl flex items-center gap-3 text-[var(--ds-status-danger-fg)]"
          >
            <AlertOctagon className="w-5 h-5 shrink-0" />
            <div>
              <p className="font-semibold text-sm">Operasi Digagalkan</p>
              <p className="text-xs">{errorMessage}</p>
            </div>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs"
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Tarik dari Gudang/Kantor <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <select
                  value={form.office_id}
                  onChange={(e) => setForm({ ...form, office_id: e.target.value })}
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                >
                  <option value="">-- Lokasi Pengambilan --</option>
                  {offices?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nama_kantor}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Aset/Barang yang Diminta <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <select
                  value={form.item_id}
                  onChange={(e) => setForm({ ...form, item_id: e.target.value })}
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                >
                  <option value="">-- Tentukan Barang --</option>
                  {items?.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nama_barang}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                Serahkan Kepada (Pegawai Penerima) <span className="text-[var(--ds-status-danger-fg)]">*</span>
              </label>
              <select
                value={form.employee_id}
                onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm font-sans tabular-nums focus:outline-none focus:border-[var(--ds-accent-fg)]"
              >
                <option value="">-- Pilih Pegawai BKSDA --</option>
                {employees?.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nama_lengkap} (NIP: {emp.nip})
                  </option>
                ))}
              </select>
              <p className="text-xs text-[var(--ds-fg-muted)]">
                Mencakup nama dari Modul Kepegawaian (HRIS).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Jumlah Dikeluarkan <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <div className="relative">
                  <PackageMinus className="absolute left-3 top-3 w-4 h-4 text-[var(--ds-fg-muted)]" />
                  <input
                    type="number"
                    min="1"
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    placeholder="Contoh: 2"
                    className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg pl-9 pr-3 py-2.5 text-sm font-semibold font-sans tabular-nums focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Tujuan / Alasan Pemakaian
                </label>
                <input
                  type="text"
                  value={form.keterangan}
                  onChange={(e) => setForm({ ...form, keterangan: e.target.value })}
                  placeholder="Contoh: Keperluan Rapat Koordinasi"
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                />
              </div>
            </div>

            <hr className="border-[var(--ds-border-subtle)]" />

            <div className="flex justify-end gap-2">
              <Button
                asChild
                variant="outline"
                className="h-10 px-4 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] text-xs font-semibold"
              >
                <Link href="/inventory">Batal</Link>
              </Button>
              <Button
                type="submit"
                disabled={mutation.isPending}
                className="h-10 px-5 rounded-lg font-semibold text-xs text-[var(--ds-accent-on-solid)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] gap-2 cursor-pointer"
              >
                {mutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {mutation.isPending ? "Memverifikasi Saldo..." : "Keluarkan Barang"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

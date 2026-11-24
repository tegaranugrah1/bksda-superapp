"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowRightLeft,
  Building2,
  Loader2,
  Mail,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { useDebounce } from "@/hooks/use-debounce";

interface OperatorUser {
  id: number;
  name: string;
  username: string;
  email: string;
  dereporting_role: string;
  dereporting_bidang_id: string | null;
  dereporting_bidang?: {
    id: string;
    nama: string;
  } | null;
}

interface CandidateUser {
  id: number;
  name: string;
  username: string;
  email: string;
}

interface BidangItem {
  id: string;
  nama: string;
}

export default function DeReportingOperatorPage() {
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 400);

  const [addOpen, setAddOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | "">("");
  const [selectedBidangId, setSelectedBidangId] = useState("");
  const [candidateSearch, setCandidateSearch] = useState("");

  const [mutateOpen, setMutateOpen] = useState(false);
  const [operatorToMutate, setOperatorToMutate] = useState<OperatorUser | null>(
    null
  );
  const [newBidangId, setNewBidangId] = useState("");

  const { data: operatorData, isLoading } = useQuery<{ data: OperatorUser[] }>({
    queryKey: ["dr-operators", debouncedSearch],
    queryFn: async () => {
      const res = await api.get("/dereporting/operators", {
        params: { search: debouncedSearch || undefined, paginate: "false" },
      });
      return res.data;
    },
  });

  const { data: bidangList } = useQuery<BidangItem[]>({
    queryKey: ["dr-master-bidang"],
    queryFn: async () => {
      const res = await api.get("/dereporting/master/bidang", {
        params: { paginate: "false" },
      });
      return res.data.data;
    },
  });

  const { data: candidateList } = useQuery<CandidateUser[]>({
    queryKey: ["dr-operator-candidates", candidateSearch],
    queryFn: async () => {
      const res = await api.get("/dereporting/operators/candidates", {
        params: { search: candidateSearch || undefined },
      });
      return res.data.data;
    },
    enabled: addOpen,
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      await api.post("/dereporting/operators", {
        user_id: selectedUserId,
        bidang_id: selectedBidangId,
      });
    },
    onSuccess: () => {
      toast.success("Pegawai berhasil diangkat menjadi Operator DeReporting!");
      setAddOpen(false);
      setSelectedUserId("");
      setSelectedBidangId("");
      queryClient.invalidateQueries({ queryKey: ["dr-operators"] });
    },
    onError: (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Gagal mengangkat operator.");
    },
  });

  const mutateMutation = useMutation({
    mutationFn: async () => {
      if (!operatorToMutate) return;
      await api.put(`/dereporting/operators/${operatorToMutate.id}`, {
        bidang_id: newBidangId,
      });
    },
    onSuccess: () => {
      toast.success("Wilayah tugas operator berhasil dimutasi!");
      setMutateOpen(false);
      setOperatorToMutate(null);
      setNewBidangId("");
      queryClient.invalidateQueries({ queryKey: ["dr-operators"] });
    },
    onError: (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Gagal memutasi operator.");
    },
  });

  const demoteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/dereporting/operators/${id}`);
    },
    onSuccess: () => {
      toast.success("Jabatan operator telah dicabut.");
      queryClient.invalidateQueries({ queryKey: ["dr-operators"] });
    },
    onError: () => {
      toast.error("Gagal mencabut jabatan operator.");
    },
  });

  const operators = operatorData?.data || [];
  const bidangs = bidangList || [];
  const candidates = candidateList || [];

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Operator Laporan"
        description="Manajemen penugasan staf dan pegawai sebagai Operator Pengelola Laporan per Seksi atau Bidang Wilayah."
        actions={
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari nama atau NIP operator"
                placeholder="Cari nama atau NIP..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
              />
            </div>

            <Button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-2 shrink-0"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              Angkat Operator
            </Button>
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel Operator Laporan"
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap text-xs">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] uppercase font-semibold text-xs">
                <th className="p-4">Pegawai / Operator</th>
                <th className="p-4">NIP / Akun</th>
                <th className="p-4">Kontak Email</th>
                <th className="p-4">Bidang Penugasan</th>
                <th className="p-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)]">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-16 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Memuat daftar operator...
                    </span>
                  </td>
                </tr>
              ) : operators.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-16 text-center text-[var(--ds-fg-muted)]">
                    <Users
                      className="w-8 h-8 mx-auto mb-2.5 opacity-40"
                      aria-hidden="true"
                    />
                    Belum ada staf yang diangkat menjadi Operator Laporan.
                  </td>
                </tr>
              ) : (
                operators.map((op) => (
                  <tr
                    key={op.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] font-semibold flex items-center justify-center shrink-0">
                          {op.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-semibold text-[var(--ds-fg)] text-sm">
                            {op.name}
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ds-status-success-fg)] font-medium mt-0.5">
                            <Shield className="w-3 h-3" aria-hidden="true" />
                            Operator Aktif
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4 tabular-nums text-[var(--ds-fg-secondary)] font-medium">
                      {op.username}
                    </td>
                    <td className="p-4 text-[var(--ds-fg-secondary)]">
                      <span className="flex items-center gap-1.5">
                        <Mail
                          className="w-3.5 h-3.5 text-[var(--ds-fg-muted)]"
                          aria-hidden="true"
                        />
                        {op.email}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]">
                        <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {op.dereporting_bidang?.nama || "Semua Bidang"}
                      </span>
                    </td>
                    <td className="p-4 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setOperatorToMutate(op);
                            setNewBidangId(op.dereporting_bidang_id || "");
                            setMutateOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] transition-colors font-medium text-xs"
                          title="Mutasi Bidang Tugas"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Mutasi
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (
                              confirm(
                                `Yakin ingin mencabut jabatan Operator untuk "${op.name}"? Pegawai akan dikembalikan menjadi user biasa.`
                              )
                            ) {
                              demoteMutation.mutate(op.id);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-[var(--ds-status-danger-border)] text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] transition-colors font-medium text-xs"
                          title="Cabut Jabatan Operator"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Cabut
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent
          data-module="dereporting"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <UserPlus
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Angkat Operator Laporan
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Pilih pegawai dan tentukan bidang atau wilayah tugasnya untuk
              mengelola laporan DeReporting.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!selectedUserId || !selectedBidangId) return;
              addMutation.mutate();
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Pilih Pegawai *
              </Label>
              <Input
                placeholder="Ketik nama atau NIP untuk menyaring..."
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
                className="text-xs rounded-xl mb-2 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
              <select
                required
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(Number(e.target.value))}
                className="w-full h-10 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
              >
                <option value="">-- Pilih Pegawai --</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.username})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Bidang / Wilayah Penugasan *
              </Label>
              <select
                required
                value={selectedBidangId}
                onChange={(e) => setSelectedBidangId(e.target.value)}
                className="w-full h-10 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
              >
                <option value="">-- Pilih Bidang --</option>
                {bidangs.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama}
                  </option>
                ))}
              </select>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
                className="rounded-xl text-xs min-h-9"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={
                  addMutation.isPending || !selectedUserId || !selectedBidangId
                }
                className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold min-h-9"
              >
                {addMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Memproses...
                  </>
                ) : (
                  "Angkat Operator"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={mutateOpen} onOpenChange={setMutateOpen}>
        <DialogContent
          data-module="dereporting"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <ArrowRightLeft
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Mutasi Wilayah Operator
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Pindahkan bidang tugas untuk operator{" "}
              <strong className="text-[var(--ds-fg)]">
                {operatorToMutate?.name}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newBidangId) return;
              mutateMutation.mutate();
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Pilih Bidang Baru *
              </Label>
              <select
                required
                value={newBidangId}
                onChange={(e) => setNewBidangId(e.target.value)}
                className="w-full h-10 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
              >
                <option value="">-- Pilih Bidang Baru --</option>
                {bidangs.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama}
                  </option>
                ))}
              </select>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMutateOpen(false)}
                className="rounded-xl text-xs min-h-9"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={mutateMutation.isPending || !newBidangId}
                className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold min-h-9"
              >
                {mutateMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Menyimpan...
                  </>
                ) : (
                  "Simpan Mutasi"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

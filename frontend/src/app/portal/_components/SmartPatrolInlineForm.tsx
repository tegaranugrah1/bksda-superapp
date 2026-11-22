"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft,
  Loader2,
  FileSpreadsheet,
  Plus,
  Trash2,
  Printer,
  Layers,
  Search,
  ChevronsUpDown,
  Check,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ALLOWED_REPORT_IMAGE_MIMES,
  MAX_REPORT_IMAGE_BYTES,
  filterValidReportImageFiles,
} from "./ReportFormShared";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { SmartPatrolPrint, SmartPatrolReportData, TemuanSatwaLiarItem } from "./SmartPatrolPrint";
import { toast } from "sonner";

interface SmartPatrolInlineFormProps {
  onBack: () => void;
}

interface MySuratTugasOption {
  id: string;
  nomor_surat: string | null;
  maksud_tujuan: string;
  employees?: Array<{
    id: string;
    nama_lengkap: string;
    nip: string;
    jabatan: string;
    satuan_kerja?: string;
  }>;
}

export function SmartPatrolInlineForm({ onBack }: SmartPatrolInlineFormProps) {
  const [loadingST, setLoadingST] = useState(false);
  const [stOptions, setStOptions] = useState<MySuratTugasOption[]>([]);
  
  const [selectedSTId, setSelectedSTId] = useState<string>("");
  const [stSearch, setStSearch] = useState("");
  const [stPopoverOpen, setStPopoverOpen] = useState(false);

  const [coverMode, setCoverMode] = useState<"standard" | "custom">("standard");
  const [customCoverPreview, setCustomCoverPreview] = useState<string>("");
  const customCoverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (customCoverPreview && customCoverPreview.startsWith("blob:")) {
        URL.revokeObjectURL(customCoverPreview);
      }
    };
  }, [customCoverPreview]);

  const [namaKegiatan, setNamaKegiatan] = useState("");
  const [sumberDana, setSumberDana] = useState("");
  const [tanggal, setTanggal] = useState("");
  const [dinilaiOleh, setDinilaiOleh] = useState("");
  const [disusunOleh, setDisusunOleh] = useState("");

  const [kataPengantar, setKataPengantar] = useState("");
  const [daftarIsi, setDaftarIsi] = useState("");
  const [daftarLampiran, setDaftarLampiran] = useState("");

  const [latarBelakang, setLatarBelakang] = useState("");
  const [dasarHukum, setDasarHukum] = useState("");
  const [maksud, setMaksud] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [penerimaManfaat, setPenerimaManfaat] = useState("");
  const [output, setOutput] = useState("");
  const [indikatorKinerja, setIndikatorKinerja] = useState("");
  const [satuanUkur, setSatuanUkur] = useState("");
  const [volume, setVolume] = useState("");
  const [ruangLingkup, setRuangLingkup] = useState("");

  const [waktuTempat, setWaktuTempat] = useState("");
  const [pelaksanaKegiatan, setPelaksanaKegiatan] = useState("");
  const [alatBahan, setAlatBahan] = useState("");
  const [metodePelaksanaan, setMetodePelaksanaan] = useState("");
  const [tahapanPelaksanaan, setTahapanPelaksanaan] = useState("");

  const [hasilPelaksanaanIntro, setHasilPelaksanaanIntro] = useState("");
  const [temuanSatwaLiarIntro, setTemuanSatwaLiarIntro] = useState("");
  const [temuanSatwaLiarTable, setTemuanSatwaLiarTable] = useState<TemuanSatwaLiarItem[]>([]);
  const [temuanSatwaLiarOutro, setTemuanSatwaLiarOutro] = useState("");
  const [statusKonservasiKawasan, setStatusKonservasiKawasan] = useState("");
  const [temuanAncaman, setTemuanAncaman] = useState("");
  const [kesimpulan, setKesimpulan] = useState("");
  const [saran, setSaran] = useState("");
  const [penutup, setPenutup] = useState("");

  const [tallySheetFile, setTallySheetFile] = useState<File | null>(null);
  const [sptFile, setSptFile] = useState<File | null>(null);
  const [dokumentasiFiles, setDokumentasiFiles] = useState<File[]>([]);
  const [dokumentasiPreviews, setDokumentasiPreviews] = useState<string[]>([]);

  // Prevent memory leak by creating and revoking Object URLs deterministically
  useEffect(() => {
    const urls = dokumentasiFiles.map((file) => URL.createObjectURL(file));
    setDokumentasiPreviews(urls);

    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [dokumentasiFiles]);

  // Fetch ST specifically filtered by "patrol"
  const fetchMySuratTugas = useCallback(async () => {
    setLoadingST(true);
    try {
      const resp = await api.get("/surat-tugas/my", { params: { per_page: 100 } });
      const dataArray = resp.data?.data || resp.data;
      if (Array.isArray(dataArray)) {
        const filtered = dataArray.filter((st: { maksud_tujuan?: string; nomor_surat?: string }) => 
          st.maksud_tujuan?.toLowerCase().includes("patrol") || 
          st.nomor_surat?.toLowerCase().includes("patrol")
        );
        setStOptions(filtered.length > 0 ? filtered : dataArray);
      }
    } catch (err) {
      console.error("Gagal mengambil Surat Tugas:", err);
    } finally {
      setLoadingST(false);
    }
  }, []);

  useEffect(() => {
    fetchMySuratTugas();
  }, [fetchMySuratTugas]);

  // Autofill fields when ST changes
  useEffect(() => {
    if (selectedSTId) {
      const st = stOptions.find(o => String(o.id) === String(selectedSTId));
      if (st) {
        setNamaKegiatan(st.maksud_tujuan);
        
        if (st.employees && st.employees.length > 0) {
          const jabatanList = Array.from(new Set(st.employees.map(e => e.jabatan).filter(Boolean)));
          let jabatanStr = "Tenaga Fungsional Polhut dan Tenaga Fungsional PEH";
          
          if (jabatanList.length === 1) {
            jabatanStr = jabatanList[0];
          } else if (jabatanList.length > 1) {
            const last = jabatanList.pop();
            jabatanStr = jabatanList.join(", ") + " dan " + last;
          }
          
          setPelaksanaKegiatan(`Kegiatan Smart Patrol/Patroli Perlindungan Kawasan di Kawasan Suaka Margasatwa Kelian dilaksanakan oleh ${jabatanStr}. Selain itu patrol ini juga berkolaborasi dengan personil PT. HLKL.`);
        }
      }
    }
  }, [selectedSTId, stOptions]);

  const handleCustomCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_REPORT_IMAGE_MIMES.includes(file.type)) {
      toast.error("File cover harus berupa gambar (JPG, PNG, atau WEBP).");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_REPORT_IMAGE_BYTES) {
      toast.error("Ukuran file cover maksimal 10 MB.");
      e.target.value = "";
      return;
    }
    if (customCoverPreview && customCoverPreview.startsWith("blob:")) {
      URL.revokeObjectURL(customCoverPreview);
    }
    setCustomCoverPreview(URL.createObjectURL(file));
    setCoverMode("custom");
    e.target.value = "";
  };

  const [isPrintMode, setIsPrintMode] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef({ edit: 0, print: 0 });

  const handleDokumentasiChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const validFiles = filterValidReportImageFiles(e.target.files);

    if (validFiles.length > 0) {
      setDokumentasiFiles((prev) => {
        const combined = [...prev, ...validFiles];
        if (combined.length > 30) {
          toast.warning("Maksimal 30 foto dokumentasi (kelebihannya diabaikan).");
          return combined.slice(0, 30);
        }
        return combined;
      });
    }
    e.target.value = "";
  };

  const handleToggleMode = () => {
    if (scrollContainerRef.current) {
      if (isPrintMode) {
        scrollPositions.current.print = scrollContainerRef.current.scrollTop;
      } else {
        scrollPositions.current.edit = scrollContainerRef.current.scrollTop;
      }
    }
    
    setIsPrintMode(!isPrintMode);

    setTimeout(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = !isPrintMode 
          ? scrollPositions.current.print 
          : scrollPositions.current.edit;
      }
    }, 0);
  };

  const handlePrint = () => {
    window.print();
  };

  const reportData: SmartPatrolReportData = {
    coverMode,
    customCoverPreview,
    namaKegiatan,
    sumberDana,
    tanggal,
    dinilaiOleh,
    disusunOleh,
    kataPengantar,
    daftarIsi,
    daftarLampiran,
    latarBelakang,
    dasarHukum,
    maksud,
    tujuan,
    penerimaManfaat,
    output,
    indikatorKinerja,
    satuanUkur,
    volume,
    ruangLingkup,
    waktuTempat,
    pelaksanaKegiatan,
    pelaksanaEmployees: stOptions.find((o) => String(o.id) === String(selectedSTId))?.employees,
    alatBahan,
    metodePelaksanaan,
    tahapanPelaksanaan,
    hasilPelaksanaanIntro,
    temuanSatwaLiarIntro,
    temuanSatwaLiarTable,
    temuanSatwaLiarOutro,
    statusKonservasiKawasan,
    temuanAncaman,
    kesimpulan,
    saran,
    penutup,
    dokumentasiPreviews,
    tallySheetName: tallySheetFile?.name,
    sptName: sptFile?.name,
  };

  return (
    <div className="bg-[var(--ds-surface)] rounded-2xl border border-slate-200/80 dark:border-zinc-800 shadow-xs overflow-hidden flex flex-col min-h-[60dvh]">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[var(--ds-accent-soft)]">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onBack}
            aria-label="Kembali ke Portal"
            className="min-h-11 min-w-11 p-0 rounded-lg hover:bg-[var(--ds-surface)] cursor-pointer"
          >
            <ArrowLeft aria-hidden="true" className="w-5 h-5 text-[var(--ds-fg-muted)]" />
          </Button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
              <FileSpreadsheet aria-hidden="true" className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--ds-fg)] leading-tight">
                Form Laporan SMART Patrol
              </h1>
              <p className="text-xs text-[var(--ds-fg-muted)] font-medium">Isi data form patroli kawasan.</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={handleToggleMode}
            className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-bold text-xs min-h-11 px-4 rounded-lg gap-2 shadow-xs cursor-pointer"
          >
            {isPrintMode ? (
              <>
                <Layers aria-hidden="true" className="w-4 h-4" />
                Mode Form Edit
              </>
            ) : (
              <>
                <Printer aria-hidden="true" className="w-4 h-4" />
                Pratinjau Cetak PDF
              </>
            )}
          </Button>
        </div>
      </div>

      <div ref={scrollContainerRef} className="flex-1">
        {isPrintMode ? (
          <div className="p-6 space-y-6 print:p-0 print:m-0 print:space-y-0">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] p-4 rounded-lg print:hidden">
              <div className="flex items-center gap-2">
                <FileSpreadsheet aria-hidden="true" className="w-5 h-5 text-[var(--ds-accent-fg)]" />
                <span className="text-xs font-bold text-[var(--ds-accent-fg)]">
                  Pratinjau Format Resmi Laporan SMART Patrol BKSDA Kaltim
                </span>
              </div>
              <Button
                onClick={handlePrint}
                className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-bold text-xs min-h-11 px-4 rounded-lg shadow-xs gap-2 cursor-pointer"
              >
                <Printer aria-hidden="true" className="w-4 h-4" />
                Cetak Dokumen Sekarang
              </Button>
            </div>

            <div className="border border-slate-200/80 rounded-lg p-6 bg-slate-50 text-slate-900 overflow-x-auto print:p-0 print:border-none print:bg-transparent print:shadow-none print:m-0 print:overflow-visible">
              <SmartPatrolPrint data={reportData} tallySheetFile={tallySheetFile} />
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-6">
            <div className="max-w-4xl mx-auto space-y-8 pb-12">

              <div className="bg-[var(--ds-surface-muted)] p-4 sm:p-6 rounded-lg border border-slate-200/80 dark:border-zinc-800">
                <Label htmlFor="sp-st-trigger" className="text-sm font-bold text-[var(--ds-fg)] flex items-center gap-2 mb-4">
                  Pilih Surat Tugas (Hanya Patroli)
                </Label>

            {loadingST ? (
              <div role="status" className="flex items-center gap-2 text-sm text-[var(--ds-fg-muted)]">
                <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" /> Memuat Surat Tugas...
              </div>
            ) : (
              (() => {
                const selectedST = selectedSTId ? stOptions.find((o) => String(o.id) === String(selectedSTId)) : null;
                const needle = stSearch.toLowerCase();
                const filteredST = stOptions.filter((st) =>
                  (st.nomor_surat || "").toLowerCase().includes(needle) ||
                  (st.maksud_tujuan || "").toLowerCase().includes(needle)
                );
                return (
                  <Popover open={stPopoverOpen} onOpenChange={setStPopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="sp-st-trigger"
                        variant="outline"
                        role="combobox"
                        aria-expanded={stPopoverOpen}
                        className="w-full justify-between bg-[var(--ds-surface)] min-h-11 h-auto py-3 px-4 rounded-lg border-slate-200/80 dark:border-zinc-800 cursor-pointer"
                      >
                        <div className="flex flex-col items-start gap-1 text-left truncate pr-4">
                          {selectedST ? (
                            <>
                              <span className="font-bold text-[var(--ds-fg)] text-sm truncate w-full">
                                {selectedST.nomor_surat || "[ Tanpa Nomor ST ]"}
                              </span>
                              <span className="text-xs text-[var(--ds-fg-muted)] font-normal truncate w-full">
                                {selectedST.maksud_tujuan}
                              </span>
                            </>
                          ) : (
                            <span className="text-[var(--ds-fg-muted)] font-normal text-sm">Pilih Surat Tugas...</span>
                          )}
                        </div>
                        <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent data-module="portal" className="w-[min(42rem,calc(100vw-2rem))] p-0 rounded-lg shadow-lg border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-[var(--ds-fg)]" align="start">
                      <div className="flex flex-col max-h-88">
                        <div className="flex items-center border-b border-slate-200/70 dark:border-zinc-800 px-3">
                          <Search aria-hidden="true" className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                          <Input
                            aria-label="Cari nomor atau tujuan Surat Tugas"
                            className="flex h-11 w-full bg-transparent py-3 text-sm placeholder:text-muted-foreground border-0 px-0 shadow-none"
                            placeholder="Cari nomor atau tujuan ST..."
                            value={stSearch}
                            onChange={(e) => setStSearch(e.target.value)}
                          />
                        </div>
                        <div className="overflow-y-auto flex-1 p-2 space-y-1">
                          {filteredST.map((st) => (
                            <button
                              type="button"
                              key={st.id}
                              className={cn(
                                "w-full text-left relative flex cursor-pointer select-none items-center rounded-lg px-3 min-h-11 text-sm hover:bg-[var(--ds-accent-soft)] hover:text-[var(--ds-accent-fg)]",
                                String(selectedSTId) === String(st.id) && "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] font-bold"
                              )}
                              onClick={() => {
                                setSelectedSTId(String(st.id));
                                setStPopoverOpen(false);
                                setStSearch("");
                              }}
                            >
                              <Check aria-hidden="true" className={cn("mr-2 h-4 w-4 shrink-0", String(selectedSTId) === String(st.id) ? "opacity-100" : "opacity-0")} />
                              <div className="flex flex-col flex-1 min-w-0">
                                <span className="truncate text-xs">
                                  {st.nomor_surat ? `${st.nomor_surat} - ` : ""}{st.maksud_tujuan}
                                </span>
                              </div>
                            </button>
                          ))}
                          {filteredST.length === 0 && (
                            <div className="py-6 text-center text-sm text-[var(--ds-fg-muted)]">
                              Tidak ada Surat Tugas yang cocok.
                            </div>
                          )}
                        </div>
                      </div>
                    </PopoverContent>
                  </Popover>
                );
              })()
            )}
          </div>

          <div className="space-y-4">
            <h2 className="text-xl font-bold text-[var(--ds-fg)]">i. Cover Laporan</h2>
            <input
              ref={customCoverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleCustomCoverChange}
            />
            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                type="button"
                variant={coverMode === "standard" ? "default" : "outline"}
                className={cn("flex-1 min-h-11 rounded-lg cursor-pointer", coverMode === "standard" && "bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)]")}
                onClick={() => setCoverMode("standard")}
              >
                Cover Standar BKSDA
              </Button>
              <Button
                type="button"
                variant={coverMode === "custom" ? "default" : "outline"}
                className={cn("flex-1 min-h-11 rounded-lg cursor-pointer", coverMode === "custom" && "bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)]")}
                onClick={() => customCoverInputRef.current?.click()}
              >
                Upload Cover Kustom
              </Button>
            </div>
            {coverMode === "custom" && customCoverPreview && (
              <div className="mt-4 relative rounded-lg overflow-hidden border border-slate-200/80 dark:border-zinc-800 inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={customCoverPreview}
                  alt="Cover Preview"
                  width={320}
                  height={256}
                  className="h-64 object-cover"
                  onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                />
                <Button
                  type="button"
                  variant="destructive"
                  aria-label="Hapus cover kustom"
                  className="absolute top-2 right-2 min-h-11 min-w-11 p-0 rounded-lg cursor-pointer"
                  onClick={() => { setCustomCoverPreview(""); setCoverMode("standard"); }}
                >
                  <Trash2 aria-hidden="true" className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-6">
            <h2 className="text-xl font-bold text-[var(--ds-fg)]">ii. Informasi Dasar</h2>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="sp-nama">Nama Kegiatan</Label>
                <Input id="sp-nama" value={namaKegiatan} onChange={(e) => setNamaKegiatan(e.target.value)} placeholder="Contoh: Patroli Perlindungan Kawasan..." className="min-h-11 rounded-lg" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="sp-sumber">Sumber Dana</Label>
                <select
                  id="sp-sumber"
                  className="flex min-h-11 w-full items-center justify-between rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] px-3 py-2 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                  value={sumberDana}
                  onChange={(e) => setSumberDana(e.target.value)}
                >
                  <option value="">-- Pilih Sumber Dana --</option>
                  <option value="ANGGARAN PROYEK FOLU NET SINK 2030 RBC NORWEGIA TAHAP II DAN III (FOLU NC 2&3) PADA AWP KSDAE – TAHUN ANGGARAN 2026">
                    ANGGARAN PROYEK FOLU NET SINK 2030 RBC NORWEGIA TAHAP II DAN III (FOLU NC 2&3) PADA AWP KSDAE – TAHUN ANGGARAN 2026
                  </option>
                  <option value="DIPA Balai KSDA Kalimantan Timur">DIPA Balai KSDA Kalimantan Timur</option>
                  <option value="Swadaya / Mitra Konservasi">Swadaya / Mitra Konservasi</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="sp-tgl">Tanggal Laporan</Label>
                  <Input id="sp-tgl" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="min-h-11 rounded-lg" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sp-dinilai">Dinilai Oleh</Label>
                  <Input id="sp-dinilai" value={dinilaiOleh} onChange={(e) => setDinilaiOleh(e.target.value)} placeholder="Nama Penilai..." className="min-h-11 rounded-lg" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sp-disusun">Disusun Oleh</Label>
                  <Input id="sp-disusun" value={disusunOleh} onChange={(e) => setDisusunOleh(e.target.value)} placeholder="Nama Penyusun..." className="min-h-11 rounded-lg" />
                </div>
              </div>
            </div>
          </div>

          <hr className="border-slate-200/70 dark:border-zinc-800" />

          <div className="space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-[var(--ds-fg)]"><label htmlFor="sp-kata-pengantar">iii. Kata Pengantar</label></h2>
              <Textarea id="sp-kata-pengantar" value={kataPengantar} onChange={(e) => setKataPengantar(e.target.value)} placeholder="Tuliskan pengantar kegiatan patroli..." className="min-h-48 rounded-lg" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-[var(--ds-fg)]"><label htmlFor="sp-daftar-isi">iv. Daftar Isi</label></h2>
              <Textarea id="sp-daftar-isi" value={daftarIsi} onChange={(e) => setDaftarIsi(e.target.value)} placeholder="Daftar Isi (opsional untuk versi draf)..." className="min-h-36 rounded-lg" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-[var(--ds-fg)]"><label htmlFor="sp-daftar-lampiran">v. Daftar Lampiran</label></h2>
              <Textarea id="sp-daftar-lampiran" value={daftarLampiran} onChange={(e) => setDaftarLampiran(e.target.value)} placeholder="Daftar Lampiran..." className="min-h-36 rounded-lg" />
            </div>
          </div>

          <hr className="border-slate-200/70 dark:border-zinc-800" />

          <div className="space-y-6">
            <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg">Bab I: Pendahuluan</h2>
            <div className="space-y-6">
              <div className="space-y-2"><Label htmlFor="sp-latar">A. Latar Belakang</Label><Textarea id="sp-latar" value={latarBelakang} onChange={(e) => setLatarBelakang(e.target.value)} placeholder="Uraikan latar belakang kawasan dan pelaksanaan patroli..." className="min-h-48 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-dasar">B. Dasar Hukum</Label><Textarea id="sp-dasar" value={dasarHukum} onChange={(e) => setDasarHukum(e.target.value)} placeholder="Cantumkan regulasi dan nomor Surat Tugas acuan..." className="min-h-36 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-maksud">C. Maksud</Label><Textarea id="sp-maksud" value={maksud} onChange={(e) => setMaksud(e.target.value)} placeholder="Uraikan maksud pelaksanaan patroli..." className="min-h-36 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-tujuan">Tujuan</Label><Textarea id="sp-tujuan" value={tujuan} onChange={(e) => setTujuan(e.target.value)} placeholder="Uraikan tujuan spesifik patroli..." className="min-h-40 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-penerima">D. Penerima Manfaat/Sasaran</Label><Textarea id="sp-penerima" value={penerimaManfaat} onChange={(e) => setPenerimaManfaat(e.target.value)} placeholder="Uraikan sasaran atau penerima manfaat kegiatan..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-output">E. Output</Label><Textarea id="sp-output" value={output} onChange={(e) => setOutput(e.target.value)} placeholder="Uraikan keluaran (output) kegiatan..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-indikator">F. Indikator Kinerja Kegiatan</Label><Textarea id="sp-indikator" value={indikatorKinerja} onChange={(e) => setIndikatorKinerja(e.target.value)} placeholder="Uraikan indikator kinerja yang dicapai..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-satuan">G. Satuan Ukur</Label><Textarea id="sp-satuan" value={satuanUkur} onChange={(e) => setSatuanUkur(e.target.value)} placeholder="Contoh: hektar kawasan yang dipatroli..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-volume">H. Volume</Label><Textarea id="sp-volume" value={volume} onChange={(e) => setVolume(e.target.value)} placeholder="Uraikan volume/luas cakupan kegiatan..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-lingkup">I. Ruang Lingkup</Label><Textarea id="sp-lingkup" value={ruangLingkup} onChange={(e) => setRuangLingkup(e.target.value)} placeholder="Uraikan cakupan wilayah, pola, dan objek pemantauan..." className="min-h-36 rounded-lg" /></div>
            </div>
          </div>

          <hr className="border-slate-200/70 dark:border-zinc-800" />

          <div className="space-y-6">
            <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg">Bab II: Metodologi</h2>
            <div className="space-y-6">
              <div className="space-y-2"><Label htmlFor="sp-waktu">A. Waktu dan Tempat</Label><Textarea id="sp-waktu" value={waktuTempat} onChange={(e) => setWaktuTempat(e.target.value)} placeholder="Cantumkan tanggal pelaksanaan dan lokasi kawasan..." className="min-h-28 rounded-lg" /></div>
              <div className="space-y-2">
                <Label htmlFor="sp-pelaksana">B. Pelaksana Kegiatan</Label>
                <Textarea id="sp-pelaksana" value={pelaksanaKegiatan} onChange={(e) => setPelaksanaKegiatan(e.target.value)} placeholder="Uraikan personel atau instansi kolaborator..." className="min-h-28 rounded-lg" />

                {reportData.pelaksanaEmployees && reportData.pelaksanaEmployees.length > 0 && (
                  <div className="mt-4 border border-slate-200/80 dark:border-zinc-800 rounded-lg overflow-hidden">
                    <div className="bg-[var(--ds-surface-muted)] px-4 py-2 text-sm font-semibold border-b border-slate-200/70 dark:border-zinc-800">
                      Preview Tabel Tim Patroli (Otomatis dari ST)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-[var(--ds-surface-muted)] text-[var(--ds-fg-muted)]">
                          <tr>
                            <th className="px-4 py-2 font-medium w-12 text-center">No</th>
                            <th className="px-4 py-2 font-medium">Nama</th>
                            <th className="px-4 py-2 font-medium">NIP</th>
                            <th className="px-4 py-2 font-medium">Jabatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70 dark:divide-zinc-800">
                          {reportData.pelaksanaEmployees.map((emp, idx) => (
                            <tr key={emp.id || idx} className="hover:bg-[var(--ds-surface-muted)]">
                              <td className="px-4 py-2 text-center tabular-nums">{idx + 1}.</td>
                              <td className="px-4 py-2 font-medium">{emp.nama_lengkap}</td>
                              <td className="px-4 py-2 text-[var(--ds-fg-muted)] tabular-nums">{emp.nip}</td>
                              <td className="px-4 py-2 text-[var(--ds-fg-muted)]">{emp.jabatan}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
              <div className="space-y-2"><Label htmlFor="sp-alat">C. Alat dan Bahan</Label><Textarea id="sp-alat" value={alatBahan} onChange={(e) => setAlatBahan(e.target.value)} placeholder="Daftar peralatan dan bahan patroli..." className="min-h-36 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-metode">D. Metode Pelaksanaan</Label><Textarea id="sp-metode" value={metodePelaksanaan} onChange={(e) => setMetodePelaksanaan(e.target.value)} placeholder="Jelaskan metode observasi, penyadartahuan, atau penindakan..." className="min-h-36 rounded-lg" /></div>
              <div className="space-y-2"><Label htmlFor="sp-tahapan">E. Tahapan Pelaksanaan Kegiatan</Label><Textarea id="sp-tahapan" value={tahapanPelaksanaan} onChange={(e) => setTahapanPelaksanaan(e.target.value)} placeholder="Urutan persiapan, pengambilan data, dan pelaporan..." className="min-h-40 rounded-lg" /></div>
            </div>
          </div>

          <hr className="border-slate-200/70 dark:border-zinc-800" />

          <div className="space-y-8">
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg">Bab III: Hasil Kegiatan</h2>
              <div className="space-y-4 border border-slate-200/80 dark:border-zinc-800 rounded-lg p-4">
                <h3 className="font-bold text-sm text-[var(--ds-fg)]">A. Hasil Pelaksanaan</h3>
                <div className="space-y-2">
                  <Label htmlFor="sp-hasil-intro">Pengantar Hasil Pelaksanaan</Label>
                  <Textarea id="sp-hasil-intro" value={hasilPelaksanaanIntro} onChange={(e) => setHasilPelaksanaanIntro(e.target.value)} placeholder="Ringkasan jalannya kegiatan patroli di lapangan..." className="min-h-32 rounded-lg" />
                </div>

                <div className="space-y-4 pt-4 border-t border-slate-200/70 dark:border-zinc-800">
                  <h4 className="font-bold text-sm text-[var(--ds-fg)]">1. Temuan Satwa Liar</h4>
                  <div className="space-y-2">
                    <Label htmlFor="sp-satwa-intro">Pengantar Temuan Satwa Liar</Label>
                    <Textarea id="sp-satwa-intro" value={temuanSatwaLiarIntro} onChange={(e) => setTemuanSatwaLiarIntro(e.target.value)} placeholder="Pengantar hasil observasi fauna..." className="min-h-24 rounded-lg" />
                  </div>

                  <div className="space-y-2 border border-slate-200/80 dark:border-zinc-800 p-4 rounded-lg">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <Label>Tabel 1. Data Satwa Liar</Label>
                      <Button type="button" variant="outline" className="min-h-11 rounded-lg cursor-pointer" onClick={() => setTemuanSatwaLiarTable([...temuanSatwaLiarTable, { id: Date.now().toString(), namaLokal: '', namaIlmiah: '', tipeTemuan: 'Langsung' }])}>
                        <Plus aria-hidden="true" className="w-4 h-4 mr-1" /> Tambah Baris
                      </Button>
                    </div>
                    {temuanSatwaLiarTable.length === 0 ? (
                      <p className="text-xs text-[var(--ds-fg-muted)] py-3">Belum ada baris data temuan satwa. Klik Tambah Baris untuk mencatat perjumpaan.</p>
                    ) : (
                      <div className="space-y-2">
                        {temuanSatwaLiarTable.map((item, idx) => (
                          <div key={item.id} className="flex flex-wrap sm:flex-nowrap gap-2 items-center bg-[var(--ds-surface-muted)] p-2 rounded-lg">
                            <span className="text-sm font-bold w-6 text-center tabular-nums">{idx + 1}.</span>
                            <Input aria-label={`Nama lokal satwa baris ${idx + 1}`} placeholder="Nama Lokal" value={item.namaLokal} onChange={(e) => {
                              const newTable = [...temuanSatwaLiarTable];
                              newTable[idx].namaLokal = e.target.value;
                              setTemuanSatwaLiarTable(newTable);
                            }} className="min-h-11 flex-1 min-w-32 rounded-lg" />
                            <Input aria-label={`Nama ilmiah satwa baris ${idx + 1}`} placeholder="Nama Ilmiah" value={item.namaIlmiah} onChange={(e) => {
                              const newTable = [...temuanSatwaLiarTable];
                              newTable[idx].namaIlmiah = e.target.value;
                              setTemuanSatwaLiarTable(newTable);
                            }} className="min-h-11 flex-1 min-w-32 rounded-lg" />
                            <select aria-label={`Tipe temuan satwa baris ${idx + 1}`} className="flex min-h-11 w-36 items-center justify-between rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] px-3 py-2 text-sm text-[var(--ds-fg)]" value={item.tipeTemuan} onChange={(e) => {
                              const newTable = [...temuanSatwaLiarTable];
                              newTable[idx].tipeTemuan = e.target.value as "Langsung" | "Tidak Langsung";
                              setTemuanSatwaLiarTable(newTable);
                            }}>
                              <option value="Langsung">Langsung</option>
                              <option value="Tidak Langsung">Tidak Langsung</option>
                            </select>
                            <Button type="button" variant="ghost" aria-label={`Hapus baris satwa nomor ${idx + 1}`} className="min-h-11 min-w-11 p-0 text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] rounded-lg cursor-pointer" onClick={() => {
                              setTemuanSatwaLiarTable(temuanSatwaLiarTable.filter((_, i) => i !== idx));
                            }}>
                              <Trash2 aria-hidden="true" className="w-4 h-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sp-satwa-outro">Penutup Temuan Satwa Liar</Label>
                    <Textarea id="sp-satwa-outro" value={temuanSatwaLiarOutro} onChange={(e) => setTemuanSatwaLiarOutro(e.target.value)} placeholder="Penjelasan tambahan temuan satwa liar..." className="min-h-24 rounded-lg" />
                  </div>
                </div>

                <div className="space-y-2 pt-4 border-t border-slate-200/70 dark:border-zinc-800">
                  <h4 className="font-bold text-sm text-[var(--ds-fg)] pb-1"><label htmlFor="sp-status-kawasan">2. Status Konservasi Kawasan</label></h4>
                  <Textarea id="sp-status-kawasan" value={statusKonservasiKawasan} onChange={(e) => setStatusKonservasiKawasan(e.target.value)} placeholder="Catat kondisi flora, habitat, dan sarana kawasan..." className="min-h-24 rounded-lg" />
                </div>

                <div className="space-y-2 pt-4 border-t border-slate-200/70 dark:border-zinc-800">
                  <h4 className="font-bold text-sm text-[var(--ds-fg)] pb-1"><label htmlFor="sp-ancaman">3. Temuan Ancaman</label></h4>
                  <Textarea id="sp-ancaman" value={temuanAncaman} onChange={(e) => setTemuanAncaman(e.target.value)} placeholder="Catat gangguan keamanan, pelanggaran, atau potensi ancaman..." className="min-h-36 rounded-lg" />
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg">Bab IV: Simpulan dan Saran</h2>
              <div className="space-y-4 border border-slate-200/80 dark:border-zinc-800 rounded-lg p-4">
                <div className="space-y-2">
                  <h3 className="font-bold text-sm text-[var(--ds-fg)]"><label htmlFor="sp-kesimpulan">A. Kesimpulan</label></h3>
                  <Textarea id="sp-kesimpulan" value={kesimpulan} onChange={(e) => setKesimpulan(e.target.value)} placeholder="Rumuskan kesimpulan hasil patroli..." className="min-h-40 rounded-lg" />
                </div>
                <div className="space-y-2 pt-4 border-t border-slate-200/70 dark:border-zinc-800">
                  <h3 className="font-bold text-sm text-[var(--ds-fg)]"><label htmlFor="sp-saran">B. Saran/Rekomendasi</label></h3>
                  <Textarea id="sp-saran" value={saran} onChange={(e) => setSaran(e.target.value)} placeholder="Tuliskan saran tindak lanjut berdasarkan temuan lapangan..." className="min-h-40 rounded-lg" />
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg"><label htmlFor="sp-penutup">Bab V: Penutup</label></h2>
              <Textarea id="sp-penutup" value={penutup} onChange={(e) => setPenutup(e.target.value)} placeholder="Uraian penutup laporan..." className="min-h-36 rounded-lg" />
            </div>
          </div>

          <hr className="border-slate-200/70 dark:border-zinc-800" />

          <div className="space-y-6">
            <h2 className="text-xl font-bold text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800 inline-block px-4 py-2 rounded-lg">Lampiran</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <Label htmlFor="sp-tally">1. Tally Sheet</Label>
                <div className="flex gap-2">
                  <Input
                    id="sp-tally"
                    type="file"
                    accept=".pdf,image/*"
                    className="min-h-11 rounded-lg"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(f.type)) {
                        toast.error("File Tally Sheet harus berupa Gambar atau PDF.");
                        e.target.value = "";
                        return;
                      }
                      if (f.size > 10 * 1024 * 1024) {
                        toast.error("Ukuran file tally sheet maksimal 10 MB.");
                        e.target.value = "";
                        return;
                      }
                      setTallySheetFile(f);
                    }}
                  />
                  {tallySheetFile && <Button type="button" variant="destructive" aria-label="Hapus file Tally Sheet" className="min-h-11 min-w-11 p-0 rounded-lg cursor-pointer" onClick={() => setTallySheetFile(null)}><Trash2 aria-hidden="true" className="w-4 h-4" /></Button>}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="sp-spt">2. Surat Perintah Tugas (SPT)</Label>
                <div className="flex gap-2">
                  <Input
                    id="sp-spt"
                    type="file"
                    accept=".pdf,image/*"
                    className="min-h-11 rounded-lg"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(f.type)) {
                        toast.error("File SPT harus berupa Gambar atau PDF.");
                        e.target.value = "";
                        return;
                      }
                      if (f.size > 10 * 1024 * 1024) {
                        toast.error("Ukuran file SPT maksimal 10 MB.");
                        e.target.value = "";
                        return;
                      }
                      setSptFile(f);
                    }}
                  />
                  {sptFile && <Button type="button" variant="destructive" aria-label="Hapus file SPT" className="min-h-11 min-w-11 p-0 rounded-lg cursor-pointer" onClick={() => setSptFile(null)}><Trash2 aria-hidden="true" className="w-4 h-4" /></Button>}
                </div>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="sp-dok">3. Dokumentasi Kegiatan Patroli</Label>
                <div className="flex gap-2">
                  <Input id="sp-dok" type="file" multiple accept="image/*" className="min-h-11 rounded-lg" onChange={handleDokumentasiChange} />
                </div>
                {dokumentasiFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {dokumentasiPreviews.map((url, idx) => (
                      <div key={idx} className="relative rounded-lg overflow-hidden border border-slate-200/80 dark:border-zinc-800">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={`Dokumentasi patroli ${idx + 1}`} width={96} height={96} className="w-24 h-24 object-cover" />
                        <Button
                          type="button"
                          variant="destructive"
                          aria-label={`Hapus foto dokumentasi ${idx + 1}`}
                          className="absolute top-1 right-1 min-h-11 min-w-11 p-0 rounded-lg cursor-pointer"
                          onClick={() => setDokumentasiFiles(prev => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 aria-hidden="true" className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  </div>
);
}

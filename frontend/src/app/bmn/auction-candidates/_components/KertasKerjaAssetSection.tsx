import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, Copy, Plus, Printer, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { AuctionAsset } from "../_lib/auction-helpers";
import { formatPlainRupiah } from "../_lib/auction-helpers";
import { printDocumentWindow, KERTAS_KERJA_PRINT_CSS } from "../_lib/print-helpers";
import { useEmployeeOptions, type EmployeeOption } from "../_hooks/useEmployeeOptions";

export interface WorksheetSourceAsset {
  id: string;
  nama_barang: string;
  merk_tipe?: string | null;
  kode_barang?: string | null;
  nup?: string | number | null;
  jenis_bmn?: string | null;
  nilai_taksiran?: number | null;
  worksheet: WorksheetState;
}

interface KertasKerjaAssetSectionProps {
  asset: AuctionAsset;
  worksheetNumber: number;
  employees?: EmployeeOption[];
  onClose: () => void;
  initialState?: Partial<WorksheetState> | null;
  isSaving?: boolean;
  onSave?: (payload: { nilaiTaksiran: number; worksheet: WorksheetState }) => void;
  availableSourceAssets?: WorksheetSourceAsset[];
}

interface LelangRow {
  data: string;
  kode: string;
  tipe: string;
  harga: string;
  waktu: string;
  lokasi: string;
  kategori: string;
  tahun: string;
  tipeAdj: string;
  merekAdj: string;
  waktuAdj: string;
  lokasiAdj: string;
  tahunAdj: string;
  totalAdj: string;
  nilaiTaksiran: string;
}

export interface WorksheetState {
  namaObjek: string;
  lokasiObjek: string;
  roda2Atau3: boolean;
  roda4AtauLebih: boolean;
  merekKendaraan: string;
  tipeKendaraan: string;
  noPolisi: string;
  pemilikDokumen: string;
  penggunaanKendaraan: string;
  keteranganLain: string;
  nup: string;
  kategoriLokasi: string;
  warna: string;
  tahunPembuatan: string;
  bahanBakar: string;
  kondisiKendaraan: "0.5" | "0.6" | "0.7";
  bpkb: boolean;
  stnk: boolean;
  lainnya: boolean;
  tidakAda: boolean;
  masihBerlaku: boolean;
  habisMasa: boolean;
  lelangRows: LelangRow[];
  faktorLimit: string;
  lokasiTanggal: string;
  panitia1: string;
  panitia2: string;
  panitia3: string;
}

const kondisiOptions: Array<{
  value: WorksheetState["kondisiKendaraan"];
  label: string;
}> = [
  { value: "0.5", label: "0,5 (Tingkat kerusakan diatas 90%)" },
  { value: "0.6", label: "0,6 (Tingkat kerusakan diatas 80% - 90%)" },
  { value: "0.7", label: "0,7 (Tingkat kerusakan sampai dengan 80%)" },
];

const indonesianMonths = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const BLANK_DATE_SPACES = "\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0"; // 10 non-breaking spaces for manual handwritten date

function buildLokasiTanggal(city: string, isManualDate: boolean, day: string, month: string, year: string): string {
  const cityName = (city || "Samarinda").trim();
  const monthName = (month || indonesianMonths[new Date().getMonth()]).trim();
  const yearName = (year || String(new Date().getFullYear())).trim();
  if (isManualDate) {
    return `${cityName}, ${BLANK_DATE_SPACES} ${monthName} ${yearName}`;
  }
  const dayName = (day || String(new Date().getDate())).trim();
  return `${cityName}, ${dayName} ${monthName} ${yearName}`;
}

function parseLokasiTanggal(str?: string) {
  const today = new Date();
  const defaultCity = "Samarinda";
  const defaultDay = String(today.getDate());
  const defaultMonth = indonesianMonths[today.getMonth()];
  const defaultYear = String(today.getFullYear());

  if (!str) {
    return {
      city: defaultCity,
      isManualDate: false,
      day: defaultDay,
      month: defaultMonth,
      year: defaultYear,
    };
  }

  let city = defaultCity;
  let datePart = str;
  if (str.includes(",")) {
    const parts = str.split(",");
    city = parts[0].trim() || defaultCity;
    datePart = parts.slice(1).join(",").trim();
  }

  let matchedMonth = defaultMonth;
  for (const m of indonesianMonths) {
    if (new RegExp(`\\b${m}\\b`, "i").test(datePart)) {
      matchedMonth = m;
      break;
    }
  }

  const yearMatch = datePart.match(/\b(20\d\d|19\d\d)\b/);
  const year = yearMatch ? yearMatch[1] : defaultYear;

  const beforeMonth = datePart.split(matchedMonth)[0] || "";
  const dayMatch = beforeMonth.match(/\b(\d{1,2})\b/);
  const isManualDate = !dayMatch;
  const day = dayMatch ? dayMatch[1] : defaultDay;

  return {
    city,
    isManualDate,
    day,
    month: matchedMonth,
    year,
  };
}

function formatTodayLocationDate() {
  const date = new Date();
  return `Samarinda, ${date.getDate()} ${indonesianMonths[date.getMonth()]} ${date.getFullYear()}`;
}

const emptyLelangRow = (): LelangRow => ({
  data: "",
  kode: "",
  tipe: "",
  harga: "",
  waktu: "",
  lokasi: "",
  kategori: "",
  tahun: "",
  tipeAdj: "0%",
  merekAdj: "0%",
  waktuAdj: "0%",
  lokasiAdj: "0%",
  tahunAdj: "0%",
  totalAdj: "0%",
  nilaiTaksiran: "",
});

const getAssetBrand = (asset: AuctionAsset) => {
  const merk = (asset.merk_tipe || "").trim();
  if (!merk) return "";
  return merk.split(/\s+/)[0] || merk;
};

const getAssetType = (asset: AuctionAsset) => {
  const merk = (asset.merk_tipe || "").trim();
  const brand = getAssetBrand(asset);
  return brand && merk.toLowerCase().startsWith(brand.toLowerCase())
    ? merk.slice(brand.length).trim() || merk
    : merk;
};

const createDefaultRows = (asset: AuctionAsset): LelangRow[] => {
  const brand = getAssetBrand(asset) || "Toyota";
  const type = getAssetType(asset) || asset.merk_tipe || asset.nama_barang;
  const currentYear = new Date().getFullYear();

  return Array.from({ length: 3 }, (_, index) => {
    if (index > 2) return emptyLelangRow();

    const year = String((asset.tahun_perolehan || currentYear) + index + 1);
    const basePrice = Math.round((asset.nilai_perolehan || 0) * [0.38, 0.45, 0.36][index]);

    return {
      data: brand,
      kode: ["YBL2KQ", "XGTEX1", "26MRT0434"][index],
      tipe: type,
      harga: basePrice ? formatPlainRupiah(basePrice) : "",
      waktu: year,
      lokasi: index === 2 ? "Bontang" : "Samarinda",
      kategori: "3",
      tahun: String((asset.tahun_perolehan || currentYear) + index),
      tipeAdj: "0%",
      merekAdj: "0%",
      waktuAdj: index === 0 ? "2%" : index === 1 ? "6%" : "0%",
      lokasiAdj: "0%",
      tahunAdj: index === 0 ? "-14%" : index === 1 ? "-21%" : "-14%",
      totalAdj: index === 0 ? "-12%" : index === 1 ? "-15%" : "-14%",
      nilaiTaksiran: basePrice ? formatPlainRupiah(Math.round(basePrice * [0.88, 0.85, 0.86][index])) : "",
    };
  });
};

const createInitialState = (asset: AuctionAsset): WorksheetState => {
  const isMotorcycle = /sepeda\s*motor|motor/i.test(`${asset.nama_barang} ${asset.merk_tipe || ""}`);

  return {
    namaObjek: asset.merk_tipe || asset.nama_barang,
    lokasiObjek: asset.lokasi_spesifik || asset.lokasi_ruang || "Samarinda",
    roda2Atau3: isMotorcycle,
    roda4AtauLebih: !isMotorcycle,
    merekKendaraan: getAssetBrand(asset),
    tipeKendaraan: getAssetType(asset) || asset.merk_tipe || asset.nama_barang,
    noPolisi: asset.no_polisi || "",
    pemilikDokumen: "Kemenhut Ditjen KSDAE BKSDA KALTIM",
    penggunaanKendaraan: "Kendaraan Dinas",
    keteranganLain: "(diisi keterangan tambahan yang berkaitan dengan objek yang akan ditentukan nilai taksirannya)",
    nup: String(asset.nup || ""),
    kategoriLokasi: "3",
    warna: "",
    tahunPembuatan: String(asset.tahun_perolehan || ""),
    bahanBakar: "",
    kondisiKendaraan: "0.7",
    bpkb: true,
    stnk: true,
    lainnya: false,
    tidakAda: false,
    masihBerlaku: true,
    habisMasa: false,
    lelangRows: createDefaultRows(asset),
    faktorLimit: "0.7",
    lokasiTanggal: formatTodayLocationDate(),
    panitia1: "Dheny Mardiono, S.Hut., M.Sc.",
    panitia2: "Heryanto Sumanbowo, S.Hut.",
    panitia3: "Tegar Anugrah, A.Md.Kom.",
  };
};

const inputCls =
  "h-8 w-full rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] px-2 text-xs text-[var(--ds-fg)] outline-none focus:border-[var(--ds-status-danger-border)]";

function parseMoney(value: string) {
  return Number(value.replace(/[^\d-]/g, "")) || 0;
}

function formatRibuan(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const clean = String(value).replace(/\D/g, "");
  if (!clean) return "";
  return Number(clean).toLocaleString("id-ID");
}

function parsePercent(value: string) {
  const normalized = value.replace("%", "").replace(",", ".").trim();
  return Number(normalized) || 0;
}

function formatPercent(value: number) {
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace(".", ",")}%`;
}

function normalizePercentInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.endsWith("%") ? trimmed : `${trimmed}%`;
}

function getAdjustmentTotal(row: LelangRow) {
  return (
    parsePercent(row.tipeAdj) +
    parsePercent(row.merekAdj) +
    parsePercent(row.waktuAdj) +
    parsePercent(row.lokasiAdj) +
    parsePercent(row.tahunAdj)
  );
}

function getAdjustedValue(row: LelangRow) {
  const price = parseMoney(row.harga);
  if (!price) return 0;
  return Math.round(price * (1 + getAdjustmentTotal(row) / 100));
}

function WorksheetInput({
  label,
  value,
  onChange,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">{label}</span>
      <input value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={inputCls} />
    </label>
  );
}

function CellInput({
  value,
  onChange,
  className = "",
  placeholder,
  inputMode,
  onBlur,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  onBlur?: () => void;
}) {
  return (
    <input
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      inputMode={inputMode}
      onBlur={onBlur}
      className={`w-full min-w-0 border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] px-1 py-0.5 text-center outline-none focus:bg-yellow-50 ${className}`}
    />
  );
}

function CellTextarea({
  value,
  onChange,
  className = "",
  wrapAt = 18,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  wrapAt?: number;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const visualRows = Math.max(
    1,
    ...String(value || "")
      .split(/\r?\n/)
      .map((line) => Math.ceil(Math.max(line.length, 1) / wrapAt)),
  );

  useEffect(() => {
    if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")) {
      return;
    }
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.max(element.scrollHeight, visualRows * 14)}px`;
  }, [value, visualRows]);

  return (
    <textarea
      ref={ref}
      value={value ?? ""}
      rows={visualRows}
      style={{ fieldSizing: "content", minBlockSize: `${visualRows * 14}px` } as CSSProperties}
      onChange={(event) => onChange(event.target.value)}
      className={`w-full min-w-0 resize-none overflow-hidden border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] px-1 py-0.5 text-center leading-tight outline-none focus:bg-yellow-50 ${className}`}
    />
  );
}

function CheckedBox({ checked, label }: { checked: boolean; label: string }) {
  return (
    <span className="kk-check inline-flex items-center gap-1.5">
      <span className="kk-box inline-flex h-3 w-3 items-center justify-center border border-black text-[9px] leading-none">
        {checked ? "x" : ""}
      </span>
      <span>{label}</span>
    </span>
  );
}

function WorksheetCheckbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-[var(--ds-fg-secondary)]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 border-slate-200/80 dark:border-zinc-800 accent-[var(--ds-accent-solid)]"
      />
      <span>{label}</span>
    </label>
  );
}

function EmployeeSelectInput({
  label,
  employees,
  onSelect,
}: {
  label: string;
  employees: EmployeeOption[];
  onSelect: (name: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">{label}</span>
      <select
        value=""
        onChange={(event) => {
          const employee = employees.find((item) => String(item.id) === event.target.value);
          if (employee) onSelect(employee.nama_lengkap || employee.name || "");
        }}
        className={inputCls}
      >
        <option value="">-- Pilih Pegawai --</option>
        {employees.map((employee) => (
          <option key={employee.id} value={String(employee.id)}>
            {employee.nama_lengkap || employee.name || "-"}{employee.nip ? ` (NIP: ${employee.nip})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

export function handlePrintKertasKerjaAsset() {
  printDocumentWindow({
    rootId: "kertas-kerja-print-root",
    title: "Kertas Kerja Analisis BMN",
    styles: KERTAS_KERJA_PRINT_CSS,
    beforePrint: (clone) => {
      const supportsFieldSizing =
        typeof CSS !== "undefined" &&
        typeof CSS.supports === "function" &&
        CSS.supports("field-sizing", "content");
      clone.querySelectorAll("input").forEach((input) => {
        input.setAttribute("value", input.value);
      });
      clone.querySelectorAll("textarea").forEach((textarea) => {
        textarea.textContent = textarea.value;
        textarea.style.setProperty("field-sizing", "content");
        if (!supportsFieldSizing) {
          const rows = Number(textarea.getAttribute("rows") || "1");
          textarea.style.height = `${Math.max(textarea.scrollHeight, rows * 14)}px`;
        }
      });
    },
  });
}

export function KertasKerjaAssetSection({
  asset,
  worksheetNumber,
  employees,
  onClose,
  initialState,
  isSaving = false,
  onSave,
  availableSourceAssets = [],
}: KertasKerjaAssetSectionProps) {
  const [isCopyOpen, setIsCopyOpen] = useState(false);
  const copyDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isCopyOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (copyDropdownRef.current && !copyDropdownRef.current.contains(e.target as Node)) {
        setIsCopyOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isCopyOpen]);

  const { sortedEmployeesForPanitia } = useEmployeeOptions();
  const employeeList = employees && employees.length > 0 ? employees : sortedEmployeesForPanitia;

  const [state, setState] = useState<WorksheetState>(() => {
    const defaultState = createInitialState(asset);
    if (!initialState) return defaultState;

    const rows = (initialState.lelangRows?.length ? initialState.lelangRows : defaultState.lelangRows).map((row) => ({
      ...row,
      harga: row.harga ? formatRibuan(row.harga) : "",
    }));

    return {
      ...defaultState,
      ...initialState,
      lelangRows: rows,
    };
  });

  const [dateParts, setDateParts] = useState(() =>
    parseLokasiTanggal(initialState?.lokasiTanggal || state.lokasiTanggal),
  );

  useEffect(() => {
    if (initialState?.lokasiTanggal) {
      setDateParts(parseLokasiTanggal(initialState.lokasiTanggal));
    }
  }, [asset.id, initialState?.lokasiTanggal]);

  const handleDatePartChange = (patch: Partial<ReturnType<typeof parseLokasiTanggal>>) => {
    setDateParts((prev) => {
      const next = { ...prev, ...patch };
      const formatted = buildLokasiTanggal(
        next.city,
        next.isManualDate,
        next.day,
        next.month,
        next.year,
      );
      setState((current) => ({ ...current, lokasiTanggal: formatted }));
      return next;
    });
  };

  const computedRows = useMemo(
    () =>
      state.lelangRows.map((row) => ({
        row,
        totalAdj: getAdjustmentTotal(row),
        nilaiTaksiran: getAdjustedValue(row),
      })),
    [state.lelangRows],
  );
  const taksiranTotal = computedRows.reduce((sum, item) => sum + item.nilaiTaksiran, 0);
  const filledRows = computedRows.filter((item) => parseMoney(item.row.harga) > 0).length || 1;
  const rataRata = Math.round(taksiranTotal / filledRows);
  const limit = Math.round(rataRata * (Number(state.faktorLimit) || 0));
  const pembulatan = Math.floor(limit / 1000) * 1000;

  const update = <K extends keyof WorksheetState,>(key: K, value: WorksheetState[K]) => {
    setState((current) => ({ ...current, [key]: value }));
  };

  const updateKondisi = (value: WorksheetState["kondisiKendaraan"]) => {
    setState((current) => ({
      ...current,
      kondisiKendaraan: value,
      faktorLimit: value,
    }));
  };

  const updateRow = (index: number, key: keyof LelangRow, value: string) => {
    const finalValue = key === "harga" ? formatRibuan(value) : value;
    setState((current) => ({
      ...current,
      lelangRows: current.lelangRows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [key]: finalValue } : row,
      ),
    }));
  };

  const normalizePercentRow = (index: number, key: keyof LelangRow) => {
    setState((current) => ({
      ...current,
      lelangRows: current.lelangRows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [key]: normalizePercentInput(String(row[key] || "")) } : row,
      ),
    }));
  };

  const addLelangRow = () => {
    setState((current) => ({
      ...current,
      lelangRows: [...current.lelangRows, emptyLelangRow()],
    }));
  };

  const removeLelangRow = (index: number) => {
    setState((current) => ({
      ...current,
      lelangRows: current.lelangRows.filter((_, i) => i !== index),
    }));
  };



  const handleApplySourceWorksheet = (source: WorksheetSourceAsset) => {
    let sw = source.worksheet as any;
    if (!sw) return;

    try {
      if (typeof sw === "string") sw = JSON.parse(sw);
    } catch {
      return;
    }
    sw = sw?.vehicleWorksheet || sw;

    const updatedRows = (sw.lelangRows || []).map((row: any) => ({
      ...row,
      harga: row.harga ? formatRibuan(row.harga) : "",
    }));

    setState((current) => ({
      ...current,
      ...sw,
      lelangRows: updatedRows.length > 0 ? updatedRows : current.lelangRows,
      namaObjek: current.namaObjek || asset.merk_tipe || asset.nama_barang,
      nup: String(asset.nup || current.nup || ""),
      noPolisi: asset.no_polisi || current.noPolisi || "",
      merekKendaraan: current.merekKendaraan || getAssetBrand(asset),
      tipeKendaraan: current.tipeKendaraan || getAssetType(asset),
      tahunPembuatan: String(asset.tahun_perolehan || current.tahunPembuatan || sw.tahunPembuatan || ""),
      warna: current.warna || sw.warna || "",
      bahanBakar: current.bahanBakar || sw.bahanBakar || "",
      roda2Atau3: current.roda2Atau3,
      roda4AtauLebih: current.roda4AtauLebih,
    }));

    if (sw.lokasiTanggal) {
      setDateParts(parseLokasiTanggal(sw.lokasiTanggal));
    }

    setIsCopyOpen(false);
    toast.success(
      `Kertas kerja berhasil disalin dari ${source.nama_barang} (NUP ${source.nup || "-"}). Silakan tinjau dan klik Simpan.`
    );
  };

  return (
    <section id="kertas-kerja-preview" className="space-y-4">
      <div className="sticky -top-4 z-20 flex flex-col gap-3 rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] p-4 sm:flex-row sm:items-center sm:justify-between shadow-xs print:hidden">
        <div>
          <h2 className="text-xl font-bold text-[var(--ds-fg)]">Kertas Kerja Analisis Nilai Taksiran BMN</h2>
          <p className="text-sm text-[var(--ds-fg-muted)] tabular-nums">
            Nomor kertas kerja #{worksheetNumber} mengikuti urutan aset terpilih.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {availableSourceAssets.length > 0 ? (
            <div className="relative" ref={copyDropdownRef}>
              <Button
                type="button"
                variant="outline"
                aria-expanded={isCopyOpen}
                onClick={() => setIsCopyOpen((prev) => !prev)}
                className="rounded-lg gap-2 text-xs border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] hover:bg-[var(--ds-accent-soft)] hover:text-[var(--ds-accent-fg)] cursor-pointer"
                title="Salin data analisis dari kertas kerja aset lain"
              >
                <Copy className="h-4 w-4" />
                <span>Salin dari Aset Lain</span>
                <ChevronDown className={`h-3 w-3 opacity-60 transition-transform ${isCopyOpen ? "rotate-180" : ""}`} />
              </Button>

              {isCopyOpen && (
                <div className="absolute right-0 top-full mt-2 z-50 w-84 p-4 rounded-3xl shadow-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)]">
                  <div className="mb-2">
                    <h4 className="text-xs font-bold text-[var(--ds-fg)] flex items-center gap-2">
                      <Copy className="h-4 w-4 text-[var(--ds-accent-fg)]" />
                      Salin Data Kertas Kerja
                    </h4>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-1">
                      Salin data komparasi pasar, panitia, &amp; kondisi dari aset yang sudah dinilai.
                    </p>
                  </div>

                  <div className="max-h-72 overflow-y-auto space-y-2 scrollbar-thin">
                    {availableSourceAssets.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => handleApplySourceWorksheet(src)}
                        className="w-full text-left p-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] hover:bg-[var(--ds-surface)] transition-colors duration-150 ease-out group cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-xs truncate text-[var(--ds-fg)] group-hover:text-[var(--ds-fg)]">
                            {src.nama_barang}
                          </span>
                          {src.nilai_taksiran ? (
                            <span className="text-xs font-bold text-[var(--ds-accent-fg)] shrink-0 tabular-nums">
                              Rp{formatPlainRupiah(src.nilai_taksiran)}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs text-[var(--ds-fg-muted)] tabular-nums">
                          <span>NUP: {src.nup || "-"}</span>
                          {src.merk_tipe && <span>• {src.merk_tipe}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Button
              variant="outline"
              disabled
              className="rounded-lg gap-2 text-xs opacity-50 cursor-not-allowed"
              title="Belum ada aset lain di paket ini yang memiliki kertas kerja tersimpan"
            >
              <Copy className="h-4 w-4" />
              <span>Salin dari Aset Lain</span>
            </Button>
          )}

          <Button variant="outline" className="rounded-lg gap-2 text-xs" onClick={onClose}>
            <X className="h-4 w-4" />
            Tutup
          </Button>
          {onSave && (
            <Button
              className="rounded-lg gap-2 bg-[var(--ds-accent-solid)] text-xs text-[var(--ds-accent-on-solid)] hover:bg-[var(--ds-accent-hover)]"
              onClick={() => onSave({ nilaiTaksiran: pembulatan, worksheet: state })}
              disabled={isSaving}
            >
              {isSaving ? "Menyimpan..." : "Simpan Kertas Kerja & Taksiran"}
            </Button>
          )}
          <Button variant="outline" className="rounded-lg gap-2 border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs hover:bg-[var(--ds-surface-muted)]" onClick={handlePrintKertasKerjaAsset}>
            <Printer className="h-4 w-4" />
            Cetak / Save PDF
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[520px_minmax(0,1fr)] xl:items-start">
        <div className="space-y-4 print:hidden">
          <div className="rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] p-4 shadow-xs">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">Identitas Aset</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <WorksheetInput label="Nama Objek" value={state.namaObjek} onChange={(value) => update("namaObjek", value)} />
              <WorksheetInput label="Lokasi Objek" value={state.lokasiObjek} onChange={(value) => update("lokasiObjek", value)} />
              <WorksheetInput label="Kategori Lokasi" value={state.kategoriLokasi} onChange={(value) => update("kategoriLokasi", value)} />
              <WorksheetInput label="Merek Kendaraan" value={state.merekKendaraan} onChange={(value) => update("merekKendaraan", value)} />
              <WorksheetInput label="Tipe Kendaraan" value={state.tipeKendaraan} onChange={(value) => update("tipeKendaraan", value)} />
              <WorksheetInput label="Nomor Polisi" value={state.noPolisi} onChange={(value) => update("noPolisi", value)} />
              <WorksheetInput label="Pemilik Dokumen" value={state.pemilikDokumen} onChange={(value) => update("pemilikDokumen", value)} />
              <WorksheetInput label="Penggunaan Kendaraan" value={state.penggunaanKendaraan} onChange={(value) => update("penggunaanKendaraan", value)} />
              <WorksheetInput
                label="Keterangan Lain"
                value={state.keteranganLain}
                onChange={(value) => update("keteranganLain", value)}
                className="sm:col-span-2"
              />
            </div>
            <div className="mt-3 grid gap-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <WorksheetCheckbox checked={state.roda2Atau3} label="Roda 2 atau 3" onChange={(checked) => update("roda2Atau3", checked)} />
                <WorksheetCheckbox checked={state.roda4AtauLebih} label="Roda 4 atau lebih" onChange={(checked) => update("roda4AtauLebih", checked)} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <WorksheetCheckbox checked={state.bpkb} label="BPKB" onChange={(checked) => update("bpkb", checked)} />
                <WorksheetCheckbox checked={state.stnk} label="STNK" onChange={(checked) => update("stnk", checked)} />
                <WorksheetCheckbox checked={state.lainnya} label="Lainnya" onChange={(checked) => update("lainnya", checked)} />
                <WorksheetCheckbox checked={state.tidakAda} label="Tidak ada" onChange={(checked) => update("tidakAda", checked)} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <WorksheetCheckbox checked={state.masihBerlaku} label="Masih Berlaku" onChange={(checked) => update("masihBerlaku", checked)} />
                <WorksheetCheckbox checked={state.habisMasa} label="Habis Masa" onChange={(checked) => update("habisMasa", checked)} />
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] p-4 shadow-xs">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">Fisik & Ringkasan</h3>
            <div className="grid gap-2">
              <WorksheetInput label="Warna" value={state.warna} onChange={(value) => update("warna", value)} />
              <WorksheetInput label="Tahun Pembuatan" value={state.tahunPembuatan} onChange={(value) => update("tahunPembuatan", value)} />
              <WorksheetInput label="Bahan Bakar" value={state.bahanBakar} onChange={(value) => update("bahanBakar", value)} />
              <WorksheetInput
                label="Lokasi / Tanggal"
                value={state.lokasiTanggal}
                onChange={(value) => {
                  update("lokasiTanggal", value);
                  setDateParts(parseLokasiTanggal(value));
                }}
              />
            </div>

            <div className="mt-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] p-3 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dateParts.isManualDate}
                  onChange={(e) => handleDatePartChange({ isManualDate: e.target.checked })}
                  className="h-4 w-4 border-slate-200/80 dark:border-zinc-800 accent-[var(--ds-accent-solid)]"
                />
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-[var(--ds-fg)]">
                    Kosongkan Tanggal (Diisi Manual / Pulpen)
                  </span>
                  <span className="text-xs text-[var(--ds-fg-muted)]">
                    Menyisipkan spasi kosong untuk diisi tanggal bertulis tangan saat tanda tangan fisik
                  </span>
                </div>
              </label>

              <div className={`grid gap-2 ${dateParts.isManualDate ? "grid-cols-2" : "grid-cols-3"}`}>
                {!dateParts.isManualDate && (
                  <div>
                    <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">
                      Tgl
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={dateParts.day}
                      onChange={(e) => handleDatePartChange({ day: e.target.value })}
                      className={`${inputCls} tabular-nums`}
                      placeholder="Tgl"
                    />
                  </div>
                )}

                <div>
                  <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">
                    Bulan
                  </span>
                  <select
                    value={dateParts.month}
                    onChange={(e) => handleDatePartChange({ month: e.target.value })}
                    className={inputCls}
                  >
                    {indonesianMonths.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">
                    Tahun
                  </span>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={dateParts.year}
                    onChange={(e) => handleDatePartChange({ year: e.target.value })}
                    className={`${inputCls} tabular-nums`}
                    placeholder="Tahun"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] p-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">Kondisi Kendaraan</p>
              <div className="grid gap-2">
                {kondisiOptions.map((option) => (
                  <label key={option.value} className="flex items-start gap-2 text-xs text-[var(--ds-fg-secondary)]">
                    <input
                      type="radio"
                      name={`kondisi-${asset.id}`}
                      checked={state.kondisiKendaraan === option.value}
                      onChange={() => updateKondisi(option.value)}
                      className="mt-1 h-4 w-4 border-slate-200/80 dark:border-zinc-800 text-[var(--ds-status-danger-fg)] focus:ring-[var(--ds-status-danger-border)]"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">Data Lelang</h3>
              <Button size="xs" variant="outline" className="rounded-lg gap-1" onClick={addLelangRow}>
                <Plus className="h-3 w-3" />
                Tambah Baris
              </Button>
            </div>
            <p className="mt-1 text-xs text-[var(--ds-fg-muted)]">
              Minimal 3 baris. Penyesuaian mengikuti baris data hasil lelang.
            </p>
            <div className="mt-3 space-y-2">
              {state.lelangRows.map((row, index) => (
                <div key={`lelang-control-${index}`} className="flex items-center justify-between rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-[var(--ds-fg-secondary)] truncate tabular-nums">
                      Baris {index + 1}: {row.data || "Kosong"}
                    </span>
                    {row.harga && (
                      <span className="shrink-0 text-xs font-bold text-[var(--ds-accent-fg)] tabular-nums">
                        • Rp{row.harga}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeLelangRow(index)}
                    disabled={state.lelangRows.length <= 3}
                    className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[var(--ds-status-danger-fg)] transition hover:bg-[var(--ds-status-danger-bg)] disabled:cursor-not-allowed disabled:opacity-30 shrink-0"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] p-4 shadow-xs">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)]">Panitia Penaksir</h3>
            <div className="grid gap-3">
              <EmployeeSelectInput label="Ambil Pegawai 1" employees={employeeList} onSelect={(name) => update("panitia1", name)} />
              <WorksheetInput label="Nama Panitia 1" value={state.panitia1} onChange={(value) => update("panitia1", value)} />
              <EmployeeSelectInput label="Ambil Pegawai 2" employees={employeeList} onSelect={(name) => update("panitia2", name)} />
              <WorksheetInput label="Nama Panitia 2" value={state.panitia2} onChange={(value) => update("panitia2", value)} />
              <EmployeeSelectInput label="Ambil Pegawai 3" employees={employeeList} onSelect={(name) => update("panitia3", name)} />
              <WorksheetInput label="Nama Panitia 3" value={state.panitia3} onChange={(value) => update("panitia3", value)} />
            </div>
          </div>
        </div>

        <div
          id="kertas-kerja-print-root"
          className="overflow-x-auto xl:sticky xl:top-20 xl:max-h-[calc(94vh-100px)] xl:overflow-y-auto rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface-muted)] p-4 shadow-xs print:border-none print:p-0 print:shadow-none print:overflow-visible scrollbar-thin"
        >
          <div className="kk-page mx-auto min-w-245 border border-zinc-900 bg-white text-black shadow-xl print:shadow-none">
            <style jsx global>{`
              .kk-page { font-family: Arial, Helvetica, sans-serif; font-size: 8pt; }
              .kk-page table { border-collapse: collapse; width: 100%; }
              .kk-page th, .kk-page td { border: 1px solid #c8c8c8; padding: 2px 3px; vertical-align: top; }
              .kk-header { display: grid; grid-template-columns: 130px 1fr; border-bottom: 1px solid #111; min-height: 78px; }
              .kk-logo { display: flex; align-items: center; justify-content: center; }
              .kk-logo img { width: 94px; height: auto; }
              .kk-title { display: flex; flex-direction: column; justify-content: center; text-align: center; font-weight: 700; line-height: 1.25; }
              .kk-content { padding: 12px 16px 14px; }
              .kk-meta { display: grid; grid-template-columns: 145px 12px 1fr; width: 290px; margin-bottom: 7px; }
              .kk-section-title { margin: 5px 0 2px; font-weight: 700; }
              .kk-identitas { display: grid; grid-template-columns: 1fr 1fr; gap: 1px 34px; }
              .kk-row { display: grid; grid-template-columns: 172px 12px 1fr; min-height: 16px; }
              .kk-row-wide { grid-column: 1 / -1; }
              .kk-row-full { display: grid; grid-template-columns: 172px 12px 1fr; grid-column: 1 / -1; min-height: 16px; }
              .kk-right-identitas .kk-row { grid-template-columns: 112px 12px 1fr; }
              .kk-checks { display: flex; gap: 28px; align-items: center; white-space: nowrap; }
              .kk-doc-row .kk-checks { flex-wrap: nowrap; gap: 44px; }
              .kk-check { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
              .kk-bar { background: #aaa; border: 1px solid #888; text-align: center; font-weight: 700; padding: 2px; margin-top: 6px; }
              .kk-table { table-layout: fixed; }
              .kk-table th { text-align: center; font-weight: 700; }
              .kk-table th, .kk-table td { font-size: 7.1pt; line-height: 1.05; }
              .kk-table td { height: 20px; }
              .kk-table input { width: 100%; min-width: 0; border: 1px solid #c8c8c8; font: inherit; height: 16px; line-height: 1; padding: 0 2px; }
              .kk-table textarea { width: 100%; min-width: 0; border: 1px solid #c8c8c8; font: inherit; min-height: 16px; line-height: 1.05; padding: 0 2px; overflow: hidden; white-space: normal; overflow-wrap: anywhere; resize: none; }
              .kk-calculated-cell { display: block; width: 100%; min-height: 16px; border: 1px solid #c8c8c8; padding: 0 2px; text-align: right; line-height: 16px; }
              .kk-calculated-cell.center { text-align: center; }
              @media print {
                .kk-table input,
                .kk-table textarea,
                .kk-calculated-cell {
                  border-color: transparent !important;
                  background: transparent !important;
                }
                .kk-table textarea {
                  overflow: visible !important;
                }
              }
              .kk-right { text-align: right; }
              .kk-center { text-align: center; }
              .kk-summary { margin-top: 5px; font-size: 9.5px; line-height: 1.12; font-weight: 700; }
              .kk-summary-row { display: grid; grid-template-columns: 220px 1fr 38px 58px 165px; min-height: 14px; }
              .kk-summary-main { grid-column: 5; text-align: right; }
              .kk-summary-x { grid-column: 3; text-align: center; }
              .kk-summary-factor { grid-column: 4; text-align: center; }
              .kk-summary-result { grid-column: 5; text-align: right; }
              .kk-date-panitia-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin-top: 24px; text-align: center; }
              .kk-date-panitia-row > :first-child { text-align: left; padding-left: 36px; }
              .kk-date-panitia-row > :nth-child(3) { text-align: center; white-space: pre-wrap; }
              .kk-sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin-top: 58px; text-align: center; }
              .kk-box { display: inline-flex; width: 12px; height: 12px; align-items: center; justify-content: center; border: 1px solid #000; font-size: 9px; line-height: 1; }
              @media print {
                body * { visibility: hidden; }
                #kertas-kerja-print-root, #kertas-kerja-print-root * { visibility: visible; }
                #kertas-kerja-print-root { position: absolute; left: 0; top: 0; width: 100%; }
                .kk-page { width: 194mm !important; min-width: 0 !important; margin: 0 auto; box-shadow: none !important; }
              }
            `}</style>

            <div className="kk-header">
              <div className="kk-logo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo_kemenhut.png" alt="Logo Kementerian Kehutanan" />
              </div>
              <div className="kk-title">
                <div>KERTAS KERJA ANALISIS PENENTUAN NILAI TAKSIRAN BMN</div>
                <div>KEMENTERIAN KEHUTANAN</div>
                <div>TUJUAN PEMINDAHTANGANAN DENGAN PENJUALAN SECARA LELANG</div>
              </div>
            </div>

            <div className="kk-content">
              <div className="kk-meta">
                <span>Nomor Kertas Kerja</span>
                <span>:</span>
                <strong>{worksheetNumber}</strong>
              </div>

              <div className="kk-section-title">1 Identifikasi</div>
              <div className="kk-identitas">
                <div>
                  <div className="kk-row"><span>a. Nama Objek</span><span>:</span><span>{state.namaObjek}</span></div>
                  <div className="kk-row"><span>b. Lokasi Objek</span><span>:</span><span>{state.lokasiObjek}</span></div>
                  <div className="kk-row"><span>c. Jenis Kendaraan</span><span>:</span><span><CheckedBox checked={state.roda2Atau3} label="Roda 2 atau 3" /></span></div>
                  <div className="kk-row"><span>d. Merek Kendaraan</span><span>:</span><span>{state.merekKendaraan}</span></div>
                  <div className="kk-row"><span>e. Tipe Kendaraan</span><span>:</span><span>{state.tipeKendaraan}</span></div>
                  <div className="kk-row"><span>f. Identitas Kendaraan</span><span>:</span><span></span></div>
                  <div className="kk-row"><span>&nbsp;&nbsp;(i) Nomor Polisi</span><span>:</span><span>{state.noPolisi}</span></div>
                </div>
                <div className="kk-right-identitas">
                  <div className="kk-row"><span>NUP</span><span>:</span><span>{state.nup}</span></div>
                  <div className="kk-row"><span>Kategori Lokasi</span><span>:</span><span>{state.kategoriLokasi}</span></div>
                  <div className="kk-row"><span></span><span></span><span><CheckedBox checked={state.roda4AtauLebih} label="Roda 4 atau lebih" /></span></div>
                </div>
                <div className="kk-row-full kk-doc-row"><span>&nbsp;&nbsp;(ii) Dokumen Kepemilikan</span><span>:</span><span className="kk-checks"><CheckedBox checked={state.bpkb} label="BPKB" /><CheckedBox checked={state.stnk} label="STNK" /><CheckedBox checked={state.lainnya} label="Lainnya" /><CheckedBox checked={state.tidakAda} label="Tidak ada" /></span></div>
                <div className="kk-row-full"><span>&nbsp;&nbsp;(iii) Pemilik Dokumen</span><span>:</span><span>{state.pemilikDokumen}</span></div>
                <div className="kk-row-full"><span>&nbsp;&nbsp;(iv) Masa Berlaku</span><span>:</span><span className="kk-checks"><CheckedBox checked={state.masihBerlaku} label="Masih Berlaku" /><CheckedBox checked={state.habisMasa} label="Habis Masa" /></span></div>
                <div className="kk-row-full"><span>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Keterangan</span><span>:</span><span></span></div>
                <div className="kk-row kk-row-wide"><span>&nbsp;&nbsp;(v) Penggunaan Kendaraan</span><span>:</span><span>{state.penggunaanKendaraan}</span></div>
                <div className="kk-row kk-row-wide"><span>&nbsp;&nbsp;(vi) Keterangan Lain</span><span>:</span><span>{state.keteranganLain}</span></div>
              </div>

              <div className="kk-section-title">2 Fisik Kendaraan</div>
              <div className="kk-identitas">
                <div>
                  <div className="kk-row"><span>a. Warna</span><span>:</span><span>{state.warna}</span></div>
                  <div className="kk-row"><span>b. Tahun Pembuatan</span><span>:</span><span>{state.tahunPembuatan}</span></div>
                  <div className="kk-row"><span>c. Bahan Bakar</span><span>:</span><span>{state.bahanBakar}</span></div>
                </div>
                <div>
                  <div className="kk-row"><span>d. Kondisi Kendaraan</span><span>:</span><span className="space-y-0.5">
                    {kondisiOptions.map((option) => (
                      <span key={option.value}>
                        <CheckedBox checked={state.kondisiKendaraan === option.value} label={option.label} />
                        <br />
                      </span>
                    ))}
                  </span></div>
                </div>
              </div>

              <div className="kk-bar">DATA HASIL LELANG</div>
              <table className="kk-table">
                <colgroup>
                  <col style={{ width: "4%" }} />
                  <col style={{ width: "19%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "20%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "9%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Data Hasil Lelang</th>
                    <th>Kode Lelang</th>
                    <th>Tipe</th>
                    <th>Harga Lelang</th>
                    <th>Waktu lelang</th>
                    <th>Kategori Lokasi Lelang</th>
                    <th>Tahun Pembuatan</th>
                  </tr>
                </thead>
                <tbody>
                  {state.lelangRows.map((row, index) => (
                    <tr key={`lelang-${index}`}>
                      <td className="kk-center">{index + 1}</td>
                      <td><CellTextarea value={row.data} onChange={(value) => updateRow(index, "data", value)} /></td>
                      <td><CellInput value={row.kode} onChange={(value) => updateRow(index, "kode", value)} /></td>
                      <td><CellTextarea value={row.tipe} onChange={(value) => updateRow(index, "tipe", value)} /></td>
                      <td><CellInput value={row.harga} onChange={(value) => updateRow(index, "harga", value)} className="text-right font-medium" placeholder="0" inputMode="numeric" /></td>
                      <td><CellInput value={row.waktu} onChange={(value) => updateRow(index, "waktu", value)} /></td>
                      <td><CellInput value={row.lokasi} onChange={(value) => updateRow(index, "lokasi", value)} /></td>
                      <td><CellInput value={row.tahun} onChange={(value) => updateRow(index, "tahun", value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="kk-bar">PENYESUAIAN</div>
              <table className="kk-table">
                <colgroup>
                  <col style={{ width: "4%" }} />
                  <col style={{ width: "20%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "14%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "17%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Data Hasil Lelang</th>
                    <th>Tipe</th>
                    <th>Merek</th>
                    <th>Waktu</th>
                    <th>Lokasi</th>
                    <th>Tahun Pembuatan</th>
                    <th>Total</th>
                    <th>Nilai taksiran</th>
                  </tr>
                </thead>
                <tbody>
                  {computedRows.map(({ row, totalAdj, nilaiTaksiran }, index) => (
                    <tr key={`adjust-${index}`}>
                      <td className="kk-center">{index + 1}</td>
                      <td><CellTextarea value={row.data} onChange={(value) => updateRow(index, "data", value)} /></td>
                      <td><CellInput value={row.tipeAdj} onChange={(value) => updateRow(index, "tipeAdj", value)} onBlur={() => normalizePercentRow(index, "tipeAdj")} /></td>
                      <td><CellInput value={row.merekAdj} onChange={(value) => updateRow(index, "merekAdj", value)} onBlur={() => normalizePercentRow(index, "merekAdj")} /></td>
                      <td><CellInput value={row.waktuAdj} onChange={(value) => updateRow(index, "waktuAdj", value)} onBlur={() => normalizePercentRow(index, "waktuAdj")} /></td>
                      <td><CellInput value={row.lokasiAdj} onChange={(value) => updateRow(index, "lokasiAdj", value)} onBlur={() => normalizePercentRow(index, "lokasiAdj")} /></td>
                      <td><CellInput value={row.tahunAdj} onChange={(value) => updateRow(index, "tahunAdj", value)} onBlur={() => normalizePercentRow(index, "tahunAdj")} /></td>
                      <td><span className="kk-calculated-cell center">{formatPercent(totalAdj)}</span></td>
                      <td><span className="kk-calculated-cell">{nilaiTaksiran ? formatPlainRupiah(nilaiTaksiran) : ""}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="kk-summary">
                <div className="kk-summary-row">
                  <span>Nilai Taksiran</span>
                  <span className="kk-summary-main">Rp{formatPlainRupiah(taksiranTotal)},00</span>
                </div>
                <div className="kk-summary-row">
                  <span>Rata-Rata Nilai Taksiran</span>
                  <span className="kk-summary-main">Rp{formatPlainRupiah(rataRata)},00</span>
                </div>
                <div className="kk-summary-row">
                  <span>Taksiran Nilai Limit Lelang</span>
                  <span className="kk-summary-x">x</span>
                  <span className="kk-summary-factor">{state.faktorLimit.replace(".", ",")}</span>
                  <span className="kk-summary-result">Rp{formatPlainRupiah(limit)},00</span>
                </div>
                <div className="kk-summary-row">
                  <span>Pembulatan</span>
                  <span className="kk-summary-result">Rp{formatPlainRupiah(pembulatan)},00</span>
                </div>
              </div>

              <div className="kk-date-panitia-row">
                <span>Panitia Penaksir</span>
                <span></span>
                <span style={{ whiteSpace: "pre-wrap" }}>{state.lokasiTanggal}</span>
              </div>
              <div className="kk-sign">
                <span>{state.panitia1}</span>
                <span>{state.panitia2}</span>
                <span>{state.panitia3}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

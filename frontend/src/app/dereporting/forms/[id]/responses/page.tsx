"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  BarChart2,
  Calendar,
  CheckSquare,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  HardDrive,
  Hash,
  List,
  Loader2,
  MapPin,
  MessageSquare,
  Radio,
  TableProperties,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";

interface FormField {
  id: string;
  label: string;
  type: string;
  options?: string[];
  required?: boolean;
}

interface DynamicFormDetail {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  is_active?: boolean;
  drive_folder_id?: number | null;
  owning_unit_id?: number | null;
  is_global_form?: boolean;
  drive_folder?: { id: number; unit_id: number | null } | null;
  fields: FormField[];
}

interface GpsAnswerValue {
  latitude?: number | string;
  longitude?: number | string;
  accuracy?: number;
  address_hint?: string;
}

interface ParsedGpsAnswer {
  responseId: string;
  latitude: number | string;
  longitude: number | string;
  accuracy?: number;
  address_hint?: string;
  date: string;
}

interface ResponseItem {
  id: string;
  answers: Record<string, unknown>;
  file_paths: Record<string, string | string[]>;
  drive_folder_id?: number | null;
  drive_folder?: { id: number; unit_id: number | null } | null;
  ip_address: string | null;
  created_at: string;
}

interface ApiResponse {
  form: DynamicFormDetail;
  data?: ResponseItem[];
  responses?: {
    data: ResponseItem[];
    current_page: number;
    last_page: number;
    total: number;
  };
}

const CHOICE_BAR_COLORS = [
  "#725E91",
  "#326F78",
  "#36745B",
  "#926B35",
  "#3D6599",
  "#527A89",
  "#776747",
];

function getFieldTypeIcon(type: string) {
  switch (type) {
    case "radio":
      return <Radio className="w-4 h-4 text-[var(--ds-accent-fg)]" aria-hidden="true" />;
    case "checkbox":
      return <CheckSquare className="w-4 h-4 text-[var(--ds-status-success-fg)]" aria-hidden="true" />;
    case "select":
      return <List className="w-4 h-4 text-[var(--ds-status-info-fg)]" aria-hidden="true" />;
    case "textarea":
      return <MessageSquare className="w-4 h-4 text-[var(--ds-status-warning-fg)]" aria-hidden="true" />;
    case "date":
      return <Calendar className="w-4 h-4 text-[var(--ds-status-info-fg)]" aria-hidden="true" />;
    case "gps_location":
      return <MapPin className="w-4 h-4 text-[var(--ds-status-success-fg)]" aria-hidden="true" />;
    case "file":
      return <UploadCloud className="w-4 h-4 text-[var(--ds-status-danger-fg)]" aria-hidden="true" />;
    default:
      return <FileText className="w-4 h-4 text-[var(--ds-fg-muted)]" aria-hidden="true" />;
  }
}

function getFieldTypeBadge(type: string) {
  switch (type) {
    case "radio":
      return "Pilihan Ganda";
    case "checkbox":
      return "Kotak Centang";
    case "select":
      return "Dropdown";
    case "textarea":
      return "Paragraf";
    case "date":
      return "Tanggal";
    case "gps_location":
      return "Koordinat GPS";
    case "file":
      return "Berkas / Foto";
    default:
      return "Teks Singkat";
  }
}

export default function DeReportingFormResponsesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<"summary" | "table">("summary");
  const [isExporting, setIsExporting] = useState(false);

  const { data: paginatedResponse, isLoading: isLoadingTable } =
    useQuery<ApiResponse>({
      queryKey: ["dr-form-responses-paginated", id, page],
      queryFn: async () => {
        const res = await api.get(`/dereporting/forms/${id}/responses`, {
          params: { page },
        });
        return res.data;
      },
    });

  const { data: allResponse, isLoading: isLoadingAll } = useQuery<{
    form: DynamicFormDetail;
    data: ResponseItem[];
  }>({
    queryKey: ["dr-form-responses-all", id],
    queryFn: async () => {
      const res = await api.get(`/dereporting/forms/${id}/responses`, {
        params: { all: "true" },
      });
      return res.data;
    },
  });

  const form = allResponse?.form || paginatedResponse?.form;
  const allItems = allResponse?.data || [];
  const tableItems =
    paginatedResponse?.responses?.data || paginatedResponse?.data || [];
  const fields = form?.fields || [];
  const totalResponses =
    allItems.length || paginatedResponse?.responses?.total || 0;
  const latestResponseTime =
    allItems.length > 0 ? allItems[0].created_at : null;

  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const res = await api.get(`/dereporting/forms/${id}/responses/export`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: "text/csv;charset=utf-8;" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${form?.slug || "form"}_tanggapan.csv`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("File CSV berhasil diekspor!");
    } catch {
      toast.error("Gagal mengekspor data ke CSV.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadAttachment = async (
    responseId: string,
    fieldId: string,
    fieldLabel: string,
    index = 0
  ) => {
    try {
      const res = await api.get(
        `/dereporting/forms/responses/${responseId}/download/${fieldId}`,
        { params: { index }, responseType: "blob" }
      );
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${fieldLabel}_lampiran`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Lampiran berhasil diunduh.");
    } catch {
      toast.error("Gagal mengunduh berkas lampiran.");
    }
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div>
        <Link
          href="/dereporting/forms"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Kembali ke Daftar Formulir
        </Link>
      </div>

      <PageHeader
        title={`Tanggapan: ${form?.title || "Formulir"}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-3 tabular-nums">
            <span>
              Total <strong>{totalResponses}</strong> Tanggapan Masuk
            </span>
            <span aria-hidden="true">•</span>
            <a
              href={`/lapor/${form?.slug}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-[var(--ds-accent-fg)] hover:underline"
            >
              /lapor/{form?.slug}
            </a>
          </span>
        }
        className="lg:flex-wrap [&>div:first-child]:min-w-[280px]"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/dereporting/forms/${id}/builder`}
              className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 rounded-xl text-xs font-semibold border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] transition-colors"
            >
              <Edit3
                className="w-3.5 h-3.5 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              Edit Pertanyaan
            </Link>

            {(() => {
              const formSpaceId = form?.drive_folder?.unit_id ?? form?.owning_unit_id ?? null;
              const formDriveHref = form?.drive_folder_id
                ? (formSpaceId ? `/drive?space=${formSpaceId}&folder_id=${form.drive_folder_id}` : `/drive?folder_id=${form.drive_folder_id}`)
                : (formSpaceId ? `/drive?space=${formSpaceId}` : "/drive");
              return (
                <Link
                  href={formDriveHref}
                  target="_blank"
                  className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 rounded-xl text-xs font-semibold border border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] hover:bg-[var(--module-accent)] transition-colors"
                >
                  <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                  Buka Folder di BKSDA Drive
                </Link>
              );
            })()}

            <Button
              type="button"
              onClick={handleExportCsv}
              disabled={isExporting || totalResponses === 0}
              className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-2"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" aria-hidden="true" />
              )}
              Ekspor ke CSV
            </Button>
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Tampilan tanggapan formulir"
        className="flex items-center gap-2 border-b border-[var(--ds-border-subtle)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "summary"}
          onClick={() => setActiveTab("summary")}
          className={`flex items-center gap-2 min-h-11 px-4 text-xs font-semibold border-b-2 transition-colors tabular-nums ${
            activeTab === "summary"
              ? "border-[var(--module-primary)] text-[var(--ds-accent-fg)] bg-[var(--ds-accent-soft)]/50"
              : "border-transparent text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
          }`}
        >
          <BarChart2 className="w-4 h-4" aria-hidden="true" />
          Ringkasan Statistik ({totalResponses})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "table"}
          onClick={() => setActiveTab("table")}
          className={`flex items-center gap-2 min-h-11 px-4 text-xs font-semibold border-b-2 transition-colors ${
            activeTab === "table"
              ? "border-[var(--module-primary)] text-[var(--ds-accent-fg)] bg-[var(--ds-accent-soft)]/50"
              : "border-transparent text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
          }`}
        >
          <TableProperties className="w-4 h-4" aria-hidden="true" />
          Tabel Individual
        </button>
      </div>

      {activeTab === "summary" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 flex items-center gap-4 shadow-xs">
              <div className="w-11 h-11 rounded-xl bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                <BarChart2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-2xl font-semibold text-[var(--ds-fg)] tabular-nums">
                  {totalResponses}
                </p>
                <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
                  Total Tanggapan
                </p>
              </div>
            </div>

            <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 flex items-center gap-4 shadow-xs">
              <div className="w-11 h-11 rounded-xl bg-[var(--ds-status-info-bg)] border border-[var(--ds-status-info-border)] text-[var(--ds-status-info-fg)] flex items-center justify-center shrink-0">
                <Hash className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-2xl font-semibold text-[var(--ds-fg)] tabular-nums">
                  {fields.length}
                </p>
                <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
                  Total Pertanyaan
                </p>
              </div>
            </div>

            <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 flex items-center gap-4 shadow-xs">
              <div className="w-11 h-11 rounded-xl bg-[var(--ds-status-success-bg)] border border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--ds-fg)] truncate tabular-nums">
                  {latestResponseTime
                    ? new Date(latestResponseTime).toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Belum Ada"}
                </p>
                <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
                  Respons Terakhir Masuk
                </p>
              </div>
            </div>
          </div>

          {isLoadingAll ? (
            <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-16 text-center text-[var(--ds-accent-fg)] shadow-xs">
              <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3" />
              <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                Menganalisis statistik respon...
              </span>
            </div>
          ) : totalResponses === 0 ? (
            <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-16 text-center text-[var(--ds-fg-muted)] shadow-xs">
              <BarChart2
                className="w-10 h-10 mx-auto mb-3 opacity-40"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-[var(--ds-fg)]">
                Belum ada tanggapan masuk untuk dianalisis
              </p>
              <p className="text-xs text-[var(--ds-fg-muted)] mt-1">
                Bagikan tautan formulir{" "}
                <span className="font-mono text-[var(--ds-accent-fg)]">
                  /lapor/{form?.slug}
                </span>{" "}
                kepada responden.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {fields.map((field, idx) => {
                const isChoice = ["radio", "checkbox", "select"].includes(
                  field.type
                );
                const isText = ["text", "textarea"].includes(field.type);
                const isDate = field.type === "date";
                const isFile = field.type === "file";
                const isGps = field.type === "gps_location";

                let choiceStats: {
                  option: string;
                  count: number;
                  percent: number;
                }[] = [];
                let totalChoiceVotes = 0;

                if (isChoice) {
                  const counts: Record<string, number> = {};
                  (field.options || []).forEach((opt) => {
                    counts[opt] = 0;
                  });

                  allItems.forEach((item) => {
                    const raw = item.answers?.[field.id];
                    if (raw !== undefined && raw !== null && raw !== "") {
                      if (Array.isArray(raw)) {
                        raw.forEach((r) => {
                          const s = String(r);
                          counts[s] = (counts[s] || 0) + 1;
                          totalChoiceVotes++;
                        });
                      } else {
                        const s = String(raw);
                        counts[s] = (counts[s] || 0) + 1;
                        totalChoiceVotes++;
                      }
                    }
                  });

                  choiceStats = Object.entries(counts).map(([option, count]) => ({
                    option,
                    count,
                    percent:
                      totalChoiceVotes > 0
                        ? Math.round((count / totalChoiceVotes) * 100)
                        : 0,
                  }));
                }

                const textAnswers = isText
                  ? allItems
                      .map((item) => ({
                        text: String(item.answers?.[field.id] || "").trim(),
                        date: item.created_at,
                      }))
                      .filter((a) => a.text.length > 0)
                  : [];

                const dateAnswers = isDate
                  ? allItems
                      .map((item) =>
                        String(item.answers?.[field.id] || "").trim()
                      )
                      .filter((d) => d.length > 0)
                  : [];

                const fileAnswers = isFile
                  ? allItems
                      .filter((item) => item.file_paths?.[field.id])
                      .flatMap((item) => {
                        const rawPaths = item.file_paths[field.id];
                        const pathList = Array.isArray(rawPaths)
                          ? rawPaths
                          : [rawPaths];
                        return pathList.map((p, fIndex) => ({
                          responseId: item.id,
                          path: p,
                          index: fIndex,
                          date: item.created_at,
                        }));
                      })
                  : [];

                const gpsAnswers: ParsedGpsAnswer[] = isGps
                  ? allItems
                      .map((item): ParsedGpsAnswer | null => {
                        const val = item.answers?.[field.id] as
                          | GpsAnswerValue
                          | undefined;
                        if (
                          val &&
                          val.latitude !== undefined &&
                          val.longitude !== undefined
                        ) {
                          return {
                            responseId: item.id,
                            latitude: val.latitude,
                            longitude: val.longitude,
                            accuracy: val.accuracy,
                            address_hint: val.address_hint,
                            date: item.created_at,
                          };
                        }
                        return null;
                      })
                      .filter((v): v is ParsedGpsAnswer => v !== null)
                  : [];

                return (
                  <div
                    key={field.id}
                    className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--ds-border-subtle)]">
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <h3 className="font-semibold text-[var(--ds-fg)] text-sm">
                          {field.label}
                        </h3>
                      </div>

                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] border border-[var(--ds-border-subtle)] self-start sm:self-auto">
                        {getFieldTypeIcon(field.type)}
                        {getFieldTypeBadge(field.type)}
                      </span>
                    </div>

                    {isChoice && (
                      <div className="space-y-3 pt-1">
                        <div className="flex items-center justify-between text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                          <span>{choiceStats.length} Pilihan Opsi</span>
                          <span>Total {totalChoiceVotes} Pemilih</span>
                        </div>

                        <div className="space-y-2.5">
                          {choiceStats.map((stat, sIdx) => {
                            const barColor =
                              CHOICE_BAR_COLORS[sIdx % CHOICE_BAR_COLORS.length];
                            return (
                              <div key={stat.option} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold text-[var(--ds-fg)] truncate pr-2">
                                    {stat.option}
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                    <span className="text-[var(--ds-fg-muted)] text-xs">
                                      {stat.count} suara
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]">
                                      {stat.percent}%
                                    </span>
                                  </div>
                                </div>

                                <div className="w-full h-2.5 rounded-full bg-[var(--ds-surface-muted)] overflow-hidden border border-[var(--ds-border-subtle)]">
                                  <div
                                    className="h-full rounded-full transition-all duration-500"
                                    style={{
                                      width: `${stat.percent}%`,
                                      backgroundColor: barColor,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {isText && (
                      <div className="space-y-3 pt-1">
                        <div className="text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                          {textAnswers.length} Tanggapan Teks Masuk
                        </div>

                        {textAnswers.length === 0 ? (
                          <p className="text-xs text-[var(--ds-fg-muted)] italic py-3 text-center">
                            Belum ada tanggapan teks yang diisi.
                          </p>
                        ) : (
                          <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                            {textAnswers.map((item, tIdx) => (
                              <div key={tIdx}>
                                <p className="text-xs text-[var(--ds-fg)] leading-relaxed font-medium bg-[var(--ds-surface-muted)]/60 p-3 rounded-xl border border-[var(--ds-border-subtle)]">
                                  &ldquo;{item.text}&rdquo;
                                </p>
                                <span className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums mt-1 block pl-1">
                                  {new Date(item.date).toLocaleDateString(
                                    "id-ID",
                                    {
                                      day: "numeric",
                                      month: "short",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    }
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isDate && (
                      <div className="space-y-3 pt-1">
                        <div className="text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                          {dateAnswers.length} Tanggapan Tanggal Masuk
                        </div>

                        {dateAnswers.length === 0 ? (
                          <p className="text-xs text-[var(--ds-fg-muted)] italic py-3 text-center">
                            Belum ada tanggal yang diisi.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {dateAnswers.map((d, dIdx) => (
                              <span
                                key={dIdx}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold tabular-nums bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)]"
                              >
                                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                                {d}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isFile && (
                      <div className="space-y-3 pt-1">
                        <div className="text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                          {fileAnswers.length} Berkas Telah Diunggah
                        </div>

                        {fileAnswers.length === 0 ? (
                          <p className="text-xs text-[var(--ds-fg-muted)] italic py-3 text-center">
                            Belum ada lampiran berkas yang diunggah responden.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                            {fileAnswers.map((file, fIdx) => (
                              <div
                                key={fIdx}
                                className="p-3 bg-[var(--ds-surface-muted)]/60 border border-[var(--ds-border-subtle)] rounded-xl flex items-center justify-between gap-2"
                              >
                                <div className="truncate">
                                  <p className="text-xs font-semibold text-[var(--ds-fg)] truncate tabular-nums">
                                    Lampiran #{fIdx + 1}
                                  </p>
                                  <p className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums">
                                    {new Date(file.date).toLocaleDateString(
                                      "id-ID",
                                      { day: "numeric", month: "short" }
                                    )}
                                  </p>
                                </div>

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    handleDownloadAttachment(
                                      file.responseId,
                                      field.id,
                                      field.label,
                                      file.index
                                    )
                                  }
                                  className="min-h-8 text-xs rounded-lg gap-1 font-semibold text-[var(--ds-accent-fg)] border-[var(--ds-accent-soft-border)] hover:bg-[var(--ds-accent-soft)] shrink-0"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  Unduh
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isGps && (
                      <div className="space-y-3 pt-1">
                        <div className="text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                          {gpsAnswers.length} Titik Koordinat GPS Terekam
                        </div>

                        {gpsAnswers.length === 0 ? (
                          <p className="text-xs text-[var(--ds-fg-muted)] italic py-3 text-center">
                            Belum ada titik koordinat GPS yang direkam responden.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                            {gpsAnswers.map((g, gIdx) => (
                              <a
                                key={gIdx}
                                href={`https://www.google.com/maps?q=${g.latitude},${g.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-3 bg-[var(--ds-surface-muted)]/60 border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 rounded-xl flex items-center justify-between gap-2 transition-colors group"
                              >
                                <div className="truncate">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ds-status-success-fg)] tabular-nums">
                                    <MapPin
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      Titik #{gIdx + 1}:{" "}
                                      {Number(g.latitude).toFixed(4)},{" "}
                                      {Number(g.longitude).toFixed(4)}
                                    </span>
                                  </div>
                                  {g.address_hint && (
                                    <p className="text-[11px] text-[var(--ds-fg-muted)] truncate mt-0.5">
                                      {g.address_hint}
                                    </p>
                                  )}
                                  <p className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums mt-0.5">
                                    Akurasi ±
                                    {g.accuracy
                                      ? `${Math.round(g.accuracy)}m`
                                      : "GPS"}{" "}
                                    •{" "}
                                    {new Date(g.date).toLocaleDateString(
                                      "id-ID",
                                      { day: "numeric", month: "short" }
                                    )}
                                  </p>
                                </div>
                                <ExternalLink
                                  className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] shrink-0 transition-colors"
                                  aria-hidden="true"
                                />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "table" && (
        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel Tanggapan Formulir"
            className="overflow-x-auto focus:outline-none"
          >
            <table className="w-full text-left border-collapse whitespace-nowrap text-xs">
              <thead>
                <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] uppercase font-semibold text-xs">
                  <th className="p-3.5 w-12 text-center">#</th>
                  <th className="p-3.5">Tanggal Masuk</th>
                  {fields.map((field) => (
                    <th key={field.id} className="p-3.5 min-w-[160px]">
                      {field.label}
                    </th>
                  ))}
                  <th className="p-3.5">IP Address</th>
                  <th className="p-3.5 text-center">Berkas Drive</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {isLoadingTable ? (
                  <tr>
                    <td
                      colSpan={fields.length + 4}
                      className="p-16 text-center text-[var(--ds-accent-fg)]"
                    >
                      <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                      <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                        Memuat rekap tanggapan...
                      </span>
                    </td>
                  </tr>
                ) : tableItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={fields.length + 4}
                      className="p-16 text-center text-[var(--ds-fg-muted)]"
                    >
                      <TableProperties
                        className="w-8 h-8 mx-auto mb-2.5 opacity-40"
                        aria-hidden="true"
                      />
                      Belum ada tanggapan masuk untuk formulir ini.
                    </td>
                  </tr>
                ) : (
                  tableItems.map((resp, idx) => (
                    <tr
                      key={resp.id}
                      className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                    >
                      <td className="p-3.5 text-center text-[var(--ds-fg-muted)] tabular-nums">
                        {(page - 1) * 30 + (idx + 1)}
                      </td>
                      <td className="p-3.5 text-[var(--ds-fg-secondary)] tabular-nums">
                        {new Date(resp.created_at).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}{" "}
                        {new Date(resp.created_at).toLocaleTimeString("id-ID", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>

                      {fields.map((field) => {
                        const isFile = field.type === "file";
                        const rawVal = resp.answers?.[field.id];

                        if (isFile) {
                          const rawFiles = resp.file_paths?.[field.id];
                          const fileList = Array.isArray(rawFiles)
                            ? rawFiles
                            : rawFiles
                            ? [rawFiles]
                            : [];
                          return (
                            <td key={field.id} className="p-3.5">
                              {fileList.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {fileList.map((_, fIdx) => (
                                    <Button
                                      key={fIdx}
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        handleDownloadAttachment(
                                          resp.id,
                                          field.id,
                                          field.label,
                                          fIdx
                                        )
                                      }
                                      className="h-7 text-[11px] rounded-lg gap-1 font-semibold text-[var(--ds-accent-fg)] border-[var(--ds-accent-soft-border)] hover:bg-[var(--ds-accent-soft)] px-2"
                                    >
                                      <Download
                                        className="w-3 h-3"
                                        aria-hidden="true"
                                      />
                                      File #{fIdx + 1}
                                    </Button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[var(--ds-fg-muted)] italic">
                                  -
                                </span>
                              )}
                            </td>
                          );
                        }

                        if (field.type === "gps_location") {
                          const gps = resp.answers?.[field.id] as
                            | GpsAnswerValue
                            | undefined;
                          if (
                            gps &&
                            gps.latitude !== undefined &&
                            gps.longitude !== undefined
                          ) {
                            return (
                              <td key={field.id} className="p-3.5">
                                <a
                                  href={`https://www.google.com/maps?q=${gps.latitude},${gps.longitude}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold tabular-nums bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border border-[var(--ds-status-success-border)] hover:opacity-90 transition-opacity"
                                >
                                  <MapPin
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {Number(gps.latitude).toFixed(4)},{" "}
                                    {Number(gps.longitude).toFixed(4)}
                                  </span>
                                  <ExternalLink
                                    className="w-2.5 h-2.5 opacity-60"
                                    aria-hidden="true"
                                  />
                                </a>
                              </td>
                            );
                          }
                          return (
                            <td
                              key={field.id}
                              className="p-3.5 text-[var(--ds-fg-muted)] italic"
                            >
                              -
                            </td>
                          );
                        }

                        let displayVal = "-";
                        if (
                          rawVal !== undefined &&
                          rawVal !== null &&
                          rawVal !== ""
                        ) {
                          displayVal = Array.isArray(rawVal)
                            ? rawVal.join(", ")
                            : String(rawVal);
                        }

                        return (
                          <td
                            key={field.id}
                            className="p-3.5 text-[var(--ds-fg)] font-medium max-w-[280px] truncate"
                          >
                            {displayVal}
                          </td>
                        );
                      })}

                      <td className="p-3.5 text-[var(--ds-fg-muted)] font-mono text-[11px]">
                        {resp.ip_address || "-"}
                      </td>
                      <td className="p-3.5 text-center">
                        {resp.drive_folder_id ? (
                          (() => {
                            const respSpaceId = resp.drive_folder?.unit_id ?? form?.drive_folder?.unit_id ?? form?.owning_unit_id ?? null;
                            const respDriveHref = respSpaceId
                              ? `/drive?space=${respSpaceId}&folder_id=${resp.drive_folder_id}`
                              : `/drive?folder_id=${resp.drive_folder_id}`;
                            return (
                              <Link
                                href={respDriveHref}
                                target="_blank"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)] hover:opacity-90 transition-opacity"
                                title="Buka folder tanggapan di BKSDA Drive"
                              >
                                <HardDrive
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>Buka Folder</span>
                                <ExternalLink
                                  className="w-2.5 h-2.5 opacity-60"
                                  aria-hidden="true"
                                />
                              </Link>
                            );
                          })()
                        ) : (
                          <span className="text-[var(--ds-fg-muted)] italic text-[11px]">
                            -
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {paginatedResponse?.responses &&
            paginatedResponse.responses.last_page > 1 && (
              <div className="px-4 py-3 bg-[var(--ds-surface-muted)]/40 border-t border-[var(--ds-border-subtle)] flex items-center justify-between text-xs">
                <span className="text-[var(--ds-fg-muted)] tabular-nums">
                  Halaman {paginatedResponse.responses.current_page} dari{" "}
                  {paginatedResponse.responses.last_page}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="text-xs rounded-lg min-h-9"
                  >
                    Sebelumnya
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={page >= paginatedResponse.responses.last_page}
                    onClick={() => setPage((p) => p + 1)}
                    className="text-xs rounded-lg min-h-9"
                  >
                    Berikutnya
                  </Button>
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}

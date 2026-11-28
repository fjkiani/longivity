"use client";
import { useState, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { intelligenceApi, panelsApi } from "@/lib/api";
import Sidebar from "@/components/Sidebar";

type Mode = "pdf" | "sample";

const SAMPLE_PRESETS = [
  {
    id: "optimal",
    label: "Optimal / Healthy",
    description: "Favorable PhenoAge panel — decelerated aging pattern",
    lab_name: "Sample Optimal Panel",
    values: [
      { marker_key: "albumin", marker_display: "Albumin", value: 4.6, unit: "g/dL", ref_low: 3.5, ref_high: 5.0, flag: null },
      { marker_key: "creatinine", marker_display: "Creatinine", value: 0.8, unit: "mg/dL", ref_low: 0.6, ref_high: 1.2, flag: null },
      { marker_key: "glucose", marker_display: "Glucose", value: 85, unit: "mg/dL", ref_low: 70, ref_high: 99, flag: null },
      { marker_key: "alkaline_phosphatase", marker_display: "ALP", value: 55, unit: "U/L", ref_low: 40, ref_high: 129, flag: null },
      { marker_key: "wbc", marker_display: "WBC", value: 5.2, unit: "10^3/uL", ref_low: 3.8, ref_high: 10.8, flag: null },
      { marker_key: "lymphocyte_percent", marker_display: "Lymphocytes %", value: 32, unit: "%", ref_low: 20, ref_high: 40, flag: null },
      { marker_key: "mcv", marker_display: "MCV", value: 90, unit: "fL", ref_low: 80, ref_high: 100, flag: null },
      { marker_key: "rdw", marker_display: "RDW", value: 12.2, unit: "%", ref_low: 11, ref_high: 15, flag: null },
      { marker_key: "crp", marker_display: "hsCRP", value: 0.4, unit: "mg/L", ref_low: 0, ref_high: 3, flag: null },
      { marker_key: "hdl", marker_display: "HDL", value: 65, unit: "mg/dL", ref_low: 40, ref_high: 100, flag: null },
      { marker_key: "ldl", marker_display: "LDL", value: 85, unit: "mg/dL", ref_low: 0, ref_high: 100, flag: null },
      { marker_key: "hba1c", marker_display: "HbA1c", value: 5.1, unit: "%", ref_low: 4.0, ref_high: 5.6, flag: null },
    ],
  },
  {
    id: "metabolic",
    label: "Metabolic Risk (T2D-pattern)",
    description: "Elevated glucose / inflammation — accelerated aging drivers",
    lab_name: "Sample Metabolic Panel",
    values: [
      { marker_key: "albumin", marker_display: "Albumin", value: 3.9, unit: "g/dL", ref_low: 3.5, ref_high: 5.0, flag: null },
      { marker_key: "creatinine", marker_display: "Creatinine", value: 1.15, unit: "mg/dL", ref_low: 0.6, ref_high: 1.2, flag: null },
      { marker_key: "glucose", marker_display: "Glucose", value: 142, unit: "mg/dL", ref_low: 70, ref_high: 99, flag: "H" },
      { marker_key: "alkaline_phosphatase", marker_display: "ALP", value: 120, unit: "U/L", ref_low: 40, ref_high: 129, flag: null },
      { marker_key: "wbc", marker_display: "WBC", value: 9.8, unit: "10^3/uL", ref_low: 3.8, ref_high: 10.8, flag: null },
      { marker_key: "lymphocyte_percent", marker_display: "Lymphocytes %", value: 18, unit: "%", ref_low: 20, ref_high: 40, flag: "L" },
      { marker_key: "mcv", marker_display: "MCV", value: 96, unit: "fL", ref_low: 80, ref_high: 100, flag: null },
      { marker_key: "rdw", marker_display: "RDW", value: 15.8, unit: "%", ref_low: 11, ref_high: 15, flag: "H" },
      { marker_key: "crp", marker_display: "hsCRP", value: 4.8, unit: "mg/L", ref_low: 0, ref_high: 3, flag: "H" },
      { marker_key: "hdl", marker_display: "HDL", value: 38, unit: "mg/dL", ref_low: 40, ref_high: 100, flag: "L" },
      { marker_key: "ldl", marker_display: "LDL", value: 148, unit: "mg/dL", ref_low: 0, ref_high: 100, flag: "H" },
      { marker_key: "triglycerides", marker_display: "Triglycerides", value: 210, unit: "mg/dL", ref_low: 0, ref_high: 150, flag: "H" },
      { marker_key: "hba1c", marker_display: "HbA1c", value: 7.2, unit: "%", ref_low: 4.0, ref_high: 5.6, flag: "H" },
    ],
  },
  {
    id: "inflammatory",
    label: "Inflammatory / Incomplete",
    description: "High CRP with partial PhenoAge coverage — gap detection demo",
    lab_name: "Sample Inflammatory Panel",
    values: [
      { marker_key: "albumin", marker_display: "Albumin", value: 3.6, unit: "g/dL", ref_low: 3.5, ref_high: 5.0, flag: null },
      { marker_key: "glucose", marker_display: "Glucose", value: 105, unit: "mg/dL", ref_low: 70, ref_high: 99, flag: "H" },
      { marker_key: "crp", marker_display: "hsCRP", value: 8.2, unit: "mg/L", ref_low: 0, ref_high: 3, flag: "H" },
      { marker_key: "wbc", marker_display: "WBC", value: 11.2, unit: "10^3/uL", ref_low: 3.8, ref_high: 10.8, flag: "H" },
      { marker_key: "rdw", marker_display: "RDW", value: 14.5, unit: "%", ref_low: 11, ref_high: 15, flag: null },
      { marker_key: "ferritin", marker_display: "Ferritin", value: 320, unit: "ng/mL", ref_low: 30, ref_high: 400, flag: null },
      { marker_key: "homocysteine", marker_display: "Homocysteine", value: 16, unit: "umol/L", ref_low: 5, ref_high: 15, flag: "H" },
      { marker_key: "25oh_vitamin_d", marker_display: "Vitamin D", value: 22, unit: "ng/mL", ref_low: 30, ref_high: 80, flag: "L" },
    ],
  },
] as const;

export default function UploadPage() {
  const { id } = useParams<{ id: string }>();
  const fileRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<Mode>("pdf");
  const [file, setFile] = useState<File | null>(null);
  const [drawnAt, setDrawnAt] = useState(new Date().toISOString().split("T")[0]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f?.type === "application/pdf" || f?.name.endsWith(".pdf")) {
      setFile(f);
      setError("");
    } else {
      setError("Please drop a PDF file.");
    }
  }

  async function refreshIntelAfterPanel() {
    try {
      await intelligenceApi.getPatientIntelligence(id, true);
    } catch {
      /* non-blocking — CTA refreshes on patient chart */
    }
  }

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const res = await panelsApi.uploadPdf(id, file, drawnAt + "T00:00:00Z");
      setResult(res);
      await refreshIntelAfterPanel();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleSample(presetId: string) {
    const preset = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setUploading(true);
    setError("");
    try {
      const res = await panelsApi.create(id, {
        drawn_at: drawnAt + "T00:00:00Z",
        source: "manual",
        lab_name: preset.lab_name,
        notes: `Sample preset: ${preset.label}`,
        values: preset.values.map((v) => ({ ...v })),
      });
      setResult({
        lab_name: res.lab_name || preset.lab_name,
        parse_confidence: 1,
        total_markers_found: res.values?.length || preset.values.length,
        phenoage_markers_found: preset.values
          .map((v) => v.marker_key)
          .filter((k) =>
            ["albumin", "creatinine", "glucose", "alkaline_phosphatase", "wbc", "lymphocyte_percent", "mcv", "rdw", "crp"].includes(k)
          ),
        values: res.values || preset.values,
        panel_id: res.id,
      });
      await refreshIntelAfterPanel();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  if (result) {
    return (
      <div className="flex h-screen clinic-shell">
        <Sidebar />
        <main className="flex-1 overflow-auto">
          <div className="max-w-2xl mx-auto px-6 py-8">
            <div className="clinic-panel p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 bg-[var(--accent-soft)] rounded-full flex items-center justify-center">
                  <span className="text-[var(--accent)] text-lg">✓</span>
                </div>
                <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Lab Report Imported</h2>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4 text-sm">
                <div>
                  <div className="text-[var(--ink-muted)] text-xs mb-0.5">Lab</div>
                  <div className="font-medium text-[var(--ink)]">{result.lab_name || "Unknown Lab"}</div>
                </div>
                <div>
                  <div className="text-[var(--ink-muted)] text-xs mb-0.5">Parse Confidence</div>
                  <div className={`font-medium ${
                    result.parse_confidence >= 0.7 ? "text-[var(--accent)]" :
                    result.parse_confidence >= 0.4 ? "text-amber-600" : "text-red-600"
                  }`}>
                    {Math.round(result.parse_confidence * 100)}%
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ink-muted)] text-xs mb-0.5">Markers Extracted</div>
                  <div className="font-medium text-[var(--ink)]">{result.total_markers_found}</div>
                </div>
                <div>
                  <div className="text-[var(--ink-muted)] text-xs mb-0.5">PhenoAge Markers</div>
                  <div className="font-medium text-[var(--ink)]">
                    {result.phenoage_markers_found?.length || 0}/9
                  </div>
                </div>
              </div>

              {result.phenoage_markers_found?.length > 0 && (
                <div className="mb-4">
                  <div className="text-xs text-[var(--ink-muted)] mb-1">PhenoAge markers found:</div>
                  <div className="flex flex-wrap gap-1">
                    {result.phenoage_markers_found.map((m: string) => (
                      <span key={m} className="text-xs bg-[var(--accent-soft)] text-[var(--accent)] px-2 py-0.5 rounded">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="border border-[var(--border)] rounded-lg overflow-hidden mb-4">
                <div className="px-3 py-2 bg-[var(--muted)] text-xs font-medium text-[var(--ink-muted)] border-b border-[var(--border)]">
                  Extracted Values
                </div>
                <div className="max-h-48 overflow-y-auto">
                  {result.values?.map((v: any) => (
                    <div key={v.marker_key} className="flex justify-between px-3 py-1.5 text-sm border-b border-[var(--border)]/50 last:border-0">
                      <span className="text-[var(--ink-muted)]">{v.marker_display || v.marker_key}</span>
                      <span className={`font-medium ${
                        v.flag === "H" ? "text-red-600" : v.flag === "L" ? "text-amber-600" : "text-[var(--ink)]"
                      }`}>
                        {v.value} {v.unit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-3">
                <Link
                  href={`/patients/${id}`}
                  className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-5 py-2 rounded-xl transition-colors"
                >
                  View Patient →
                </Link>
                <button
                  onClick={() => { setResult(null); setFile(null); }}
                  className="px-5 py-2 text-sm text-[var(--ink-muted)] border border-[var(--border)] rounded-xl hover:bg-[var(--muted)]"
                >
                  Upload Another
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen clinic-shell">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-2xl mx-auto px-6 py-8">
          <div className="flex items-center gap-2 mb-6 text-sm">
            <Link href={`/patients/${id}`} className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
              ← Patient
            </Link>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="text-[var(--ink)]">Upload Labs</span>
          </div>

          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] mb-2">Upload Lab Report</h1>
          <p className="text-sm text-[var(--ink-muted)] mb-6">
            Import a PDF or enter a sample/manual panel for demo assessments.
          </p>

          <div className="flex gap-1 clinic-panel p-1 mb-5">
            {([
              { key: "pdf" as const, label: "PDF" },
              { key: "sample" as const, label: "Sample / Manual" },
            ]).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMode(m.key)}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  mode === m.key
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="clinic-panel p-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">Draw Date</label>
              <input
                type="date"
                value={drawnAt}
                onChange={(e) => setDrawnAt(e.target.value)}
                className="w-full border border-[var(--border)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] bg-[var(--surface-elevated)]"
              />
            </div>

            {mode === "pdf" ? (
              <>
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                    dragging ? "border-[var(--accent)] bg-[var(--accent-soft)]" :
                    file ? "border-[var(--accent)]/50 bg-[var(--accent-soft)]/50" :
                    "border-[var(--border)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { setFile(f); setError(""); }
                    }}
                  />
                  {file ? (
                    <div>
                      <div className="font-medium text-[var(--ink)] text-sm">{file.name}</div>
                      <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                        {(file.size / 1024).toFixed(0)} KB
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); setFile(null); }}
                        className="text-xs text-red-500 hover:text-red-700 mt-2"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="text-sm font-medium text-[var(--ink)]">Drop PDF here or click to browse</div>
                      <div className="text-xs text-[var(--ink-muted)] mt-1">Quest, LabCorp, or any standard lab PDF</div>
                    </div>
                  )}
                </div>

                <div className="bg-[var(--accent-soft)] border border-[var(--accent)]/20 rounded-lg px-3 py-2 text-xs text-[var(--accent)]">
                  <strong>Supported markers:</strong> Albumin, Creatinine, Glucose, ALP, WBC, Lymphocytes, MCV, RDW, hsCRP, LDL, HDL, Triglycerides, HbA1c, Testosterone, TSH, Ferritin, Vitamin D, Homocysteine, eGFR, and 40+ more.
                </div>

                <button
                  onClick={handleUpload}
                  disabled={!file || uploading}
                  className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors"
                >
                  {uploading ? "Parsing PDF..." : "Import Lab Report"}
                </button>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-[var(--ink-muted)]">
                  Create a panel from a curated sample — no PDF required.
                </p>
                {SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={uploading}
                    onClick={() => handleSample(preset.id)}
                    className="w-full text-left border border-[var(--border)] rounded-xl p-4 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors disabled:opacity-50"
                  >
                    <div className="font-semibold text-[var(--ink)] text-sm">{preset.label}</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-1">{preset.description}</div>
                    <div className="text-xs text-[var(--accent)] mt-2 font-medium">
                      {preset.values.length} markers → create panel
                    </div>
                  </button>
                ))}
              </div>
            )}

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

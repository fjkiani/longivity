"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { patientsApi, PatientCreate } from "@/lib/api";
import Sidebar from "@/components/Sidebar";

export default function NewPatientPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    date_of_birth: "",
    sex: "",
    mrn: "",
    email: "",
    phone: "",
    notes: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function update(field: string, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const payload: PatientCreate = {
        first_name: form.first_name,
        last_name: form.last_name,
      };
      (["date_of_birth", "sex", "mrn", "email", "phone", "notes"] as const).forEach((k) => {
        if (form[k]) payload[k] = form[k];
      });
      const patient = await patientsApi.create(payload);
      router.push(`/patients/${patient.id}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "w-full border border-[var(--border)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] bg-[var(--surface-elevated)] text-[var(--ink)]";

  return (
    <div className="flex h-screen clinic-shell">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-2xl mx-auto px-6 py-8">
          <div className="flex items-center gap-3 mb-8 text-sm">
            <Link href="/dashboard" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
              ← Dashboard
            </Link>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="text-[var(--ink)]">New Patient</span>
          </div>

          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] mb-6">
            Add Patient
          </h1>

          <form onSubmit={handleSubmit} className="clinic-panel p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">
                  First Name *
                </label>
                <input
                  required
                  value={form.first_name}
                  onChange={(e) => update("first_name", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">
                  Last Name *
                </label>
                <input
                  required
                  value={form.last_name}
                  onChange={(e) => update("last_name", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">
                  Date of Birth
                </label>
                <input
                  type="date"
                  value={form.date_of_birth}
                  onChange={(e) => update("date_of_birth", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">Sex</label>
                <select
                  value={form.sex}
                  onChange={(e) => update("sex", e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select...</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">MRN</label>
                <input
                  value={form.mrn}
                  onChange={(e) => update("mrn", e.target.value)}
                  placeholder="Medical record number"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--ink)] mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">Notes</label>
              <textarea
                value={form.notes}
                onChange={(e) => update("notes", e.target.value)}
                rows={3}
                className={inputClass}
              />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={loading}
                className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold px-5 py-2 rounded-xl text-sm transition-colors"
              >
                {loading ? "Saving..." : "Add Patient"}
              </button>
              <Link
                href="/dashboard"
                className="px-5 py-2 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] border border-[var(--border)] rounded-xl hover:bg-[var(--muted)] transition-colors"
              >
                Cancel
              </Link>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Patient, PatientUpdate, patientsApi } from "@/lib/api";

interface Props {
  open: boolean;
  patient: Patient;
  onClose: () => void;
  onSaved: (patient: Patient) => void;
}

const inputClass =
  "w-full border border-[var(--border)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] bg-[var(--surface-elevated)] text-[var(--ink)]";

export default function PatientEditDrawer({ open, patient, onClose, onSaved }: Props) {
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm({
      first_name: patient.first_name || "",
      last_name: patient.last_name || "",
      date_of_birth: patient.date_of_birth || "",
      sex: patient.sex || "",
      mrn: patient.mrn || "",
      email: patient.email || "",
      phone: patient.phone || "",
      notes: patient.notes || "",
    });
  }, [open, patient]);

  if (!open) return null;

  function update(field: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload: PatientUpdate = {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        date_of_birth: form.date_of_birth || null,
        sex: form.sex || null,
        mrn: form.mrn.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        notes: form.notes.trim() || null,
      };
      const updated = await patientsApi.update(patient.id, payload);
      onSaved(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to update patient");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close edit profile"
        className="absolute inset-0 bg-[var(--ink)]/30"
        onClick={onClose}
      />
      <aside className="relative w-full max-w-md h-full bg-[var(--surface-elevated)] border-l border-[var(--border)] shadow-xl overflow-auto animate-brand-rise">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Edit Profile</h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">PATCH patient demographics</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] px-2 py-1"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">First Name *</label>
              <input
                required
                value={form.first_name}
                onChange={(e) => update("first_name", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">Last Name *</label>
              <input
                required
                value={form.last_name}
                onChange={(e) => update("last_name", e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-[var(--ink)] mb-1">Date of Birth</label>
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
                <option value="">Select…</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--ink)] mb-1">MRN</label>
            <input
              value={form.mrn}
              onChange={(e) => update("mrn", e.target.value)}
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
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-[var(--danger)]">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-xl"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] text-sm px-4 py-2 rounded-xl"
            >
              Cancel
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

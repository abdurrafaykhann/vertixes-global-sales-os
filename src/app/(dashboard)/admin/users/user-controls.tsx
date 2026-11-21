"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

type Role = "ADMIN" | "MEMBER" | "VIEWER";
const ROLE_LABEL: Record<Role, string> = { ADMIN: "Administrator", MEMBER: "Member", VIEWER: "Viewer (read-only)" };

async function send(url: string, method: "POST" | "PATCH", body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return json?.error || `That didn't work (${res.status}).`;
  } catch {
    return "Couldn't reach the server. Check your connection and try again.";
  }
}

export function UserRowControls({ id, name, role, disabled, isSelf }: { id: string; name: string; role: Role; disabled: boolean; isSelf: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    const err = await send(`/api/admin/users/${id}`, "PATCH", body);
    setBusy(false);
    if (err) setError(err);
    else router.refresh();
  }

  function resetPassword() {
    const pw = window.prompt(`New password for ${name} (at least 12 characters). They will be signed out everywhere.`);
    if (pw) void change({ newPassword: pw });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`role-${id}`}>Role for {name}</label>
        <Select id={`role-${id}`} className="h-8 w-48 text-[13px]" value={role} disabled={busy || isSelf} onChange={(e) => change({ role: e.target.value }, `Change ${name} to ${ROLE_LABEL[e.target.value as Role]}? They will be signed out everywhere.`)}>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABEL[r]}</option>
          ))}
        </Select>
        <Button size="sm" variant="secondary" disabled={busy} onClick={resetPassword}>Reset password</Button>
        {!isSelf && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => change({ disabled: !disabled }, disabled ? undefined : `Deactivate ${name}? They are signed out everywhere and can't sign in until you reactivate them.`)}>
            {disabled ? "Reactivate" : "Deactivate"}
          </Button>
        )}
      </div>
      {isSelf && <p className="text-xs text-muted">This is you. You can&apos;t change your own role or deactivate yourself.</p>}
      {error && <p role="alert" className="max-w-md text-xs text-danger">{error}</p>}
    </div>
  );
}

export function CreateUserForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError(null);
    setDone(null);
    const err = await send("/api/admin/users", "POST", { email: f.get("email"), name: f.get("name"), role: f.get("role"), password: f.get("password") });
    setBusy(false);
    if (err) return setError(err);
    form.reset();
    setDone(`${f.get("name")} can now sign in.`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-3 px-5 py-4 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-[13px] text-muted">Name<Input name="name" required maxLength={100} autoComplete="off" /></label>
      <label className="flex flex-col gap-1 text-[13px] text-muted">Email<Input name="email" type="email" required autoComplete="off" /></label>
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        Role
        <Select name="role" defaultValue="MEMBER">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABEL[r]}</option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-muted">First password (12+ characters)<Input name="password" type="password" required minLength={12} maxLength={200} autoComplete="new-password" /></label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Adding…" : "Add person"}</Button>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {done && <p role="status" className="text-sm text-success">{done}</p>}
      </div>
    </form>
  );
}

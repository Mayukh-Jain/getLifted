import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "../lib/authContext";
import { getSupabaseClient } from "../lib/supabase";
import { Button, Card } from "../ui";
import { todayIso } from "../lib/calendar";

export function AccountTools() {
  const { api } = useAuth();
  const [theme, setTheme] = useState(() => localStorage.getItem("lifted.theme") ?? "system");
  const download = useMutation({mutationFn: async () => {
    const records = await api.exportRecords();
    const blob = new Blob([JSON.stringify(records,null,2)],{type:"application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "lifted-" + todayIso() + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href),1000);
  }});
  return <Card variant="white" className="space-y-4 p-5">
    <label className="block font-bold">Appearance
      <select className="field" value={theme} onChange={event => {
        const value = event.currentTarget.value;
        localStorage.setItem("lifted.theme",value);
        document.documentElement.dataset.theme = value;
        setTheme(value);
      }}>
        <option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option>
      </select>
    </label>
    <details><summary className="min-h-11 cursor-pointer py-2 font-bold">Change password</summary><PasswordForm/></details>
    <h2 className="text-xl font-bold">Download my records</h2>
    <p>This JSON file contains personal measurements, plans, workouts and meals. Photos are excluded. Keep it private.</p>
    <Button loading={download.isPending} onClick={() => download.mutate()}>Export records</Button>
    {download.isError && <p role="alert">Couldn’t export your data. Please retry.</p>}
  </Card>;
}

export function PasswordForm() {
  const [status, setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  return <form onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get("password") !== data.get("confirm")) return setStatus("Passwords must match.");
    setBusy(true);
    try {
      const client = getSupabaseClient();
      if (!client) throw new Error();
      const {error} = await client.auth.updateUser({ password: String(data.get("password")) });
      if (error) throw error;
      form.reset();
      setStatus("Password updated.");
    } catch {
      setStatus("Couldn’t change your password. Check your session or request a new recovery link.");
    } finally {
      setBusy(false);
    }
  }}>
    <label>New password<input className="field mb-3" name="password" required minLength={8} type="password" autoComplete="new-password"/></label>
    <label>Confirm password<input className="field mb-3" name="confirm" required minLength={8} type="password" autoComplete="new-password"/></label>
    <Button loading={busy} type="submit">Update password</Button>
    <p role="status">{status}</p>
  </form>;
}

export function RecoveryPage() {
  const {session, loading} = useAuth();
  return <Card variant="white"><h1 className="mb-4 text-2xl font-bold">Reset password</h1>
    {loading ? <p>Checking recovery link…</p> : session ? <PasswordForm/> : <p>Link expired. Request a new link from Sign in.</p>}
  </Card>;
}

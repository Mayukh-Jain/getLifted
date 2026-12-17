import {Preferences} from "../components/Preferences";
import { AccountTools } from "../components/AccountTools";
import { ProfileEditor } from "../components/ProfileEditor";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { Button, Card } from "../ui";

const CELEBRATED_STORAGE_KEY = "getlifted.celebratedDays";

export function SettingsPage() {
  const { api, user, signOut } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await api.deleteAccount();
      queryClient.clear();
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(CELEBRATED_STORAGE_KEY);
        for(const key of Object.keys(localStorage))if(key.startsWith("getLifted:"+user?.id+":"))localStorage.removeItem(key);
      }
      await signOut();
      navigate("/setup", { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not delete your data.");
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/plan"
          className="inline-flex min-h-[44px] items-center rounded-full border-2 border-ink/15 bg-white px-4 text-sm font-extrabold text-ink transition-colors hover:bg-sky/40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          Back to plan
        </Link>
        <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Settings
        </span>
      </div>

      <Card variant="white" className="p-5">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
          Account &amp; data
        </h1>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          {user?.email ? `Signed in as ${user.email}` : "Manage your account and privacy."}
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/privacy"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border-2 border-ink/20 bg-canvas px-4 text-sm font-extrabold text-ink transition-colors hover:bg-sky/40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            Read privacy policy
          </Link>
          <Button variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </Card>

      <ProfileEditor />
      <Preferences/>
      <AccountTools />
      <Card variant="coral" className="p-5">
        <h2 className="font-display text-xl font-extrabold text-ink">
          Delete account data
        </h2>
        <p className="mt-1 text-sm font-semibold leading-relaxed text-ink">
          Permanently removes your profile, nutrition targets, weekly workout plans,
          workout logs, bodyweight history, meal logs, and all stored meal photos.
        </p>

        <div className="mt-4">
          <Button
            variant="primary"
            onClick={() => {
              setErrorMsg(null);
              setConfirmOpen(true);
            }}
          >
            Delete my data
          </Button>
        </div>
      </Card>

      {confirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 px-4"
          role="presentation"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-desc"
            className="w-full max-w-[350px] rounded-[24px] border-2 border-ink/20 bg-white p-6 shadow-xl"
          >
            <h2
              id="delete-dialog-title"
              className="font-display text-2xl font-extrabold text-ink"
            >
              Delete all your data?
            </h2>
            <p
              id="delete-dialog-desc"
              className="mt-2 text-sm font-semibold leading-relaxed text-ink/85"
            >
              This cannot be undone. Your profile, plans, logs, weights, meals, and
              photos will be permanently deleted.
            </p>

            {errorMsg ? (
              <p role="alert" className="mt-3 text-xs font-extrabold text-ink">
                {errorMsg}
              </p>
            ) : null}

            <div className="mt-5 flex flex-col gap-2">
              <Button
                variant="primary"
                fullWidth
                loading={deleting}
                onClick={() => void handleConfirmDelete()}
              >
                Yes, delete everything
              </Button>
              <Button
                variant="ghost"
                fullWidth
                disabled={deleting}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

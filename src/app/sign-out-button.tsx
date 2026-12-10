"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton({ name }: { name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="site-signout"
      disabled={busy}
      title={`Signed in as ${name}`}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/productions");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}

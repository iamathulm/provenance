"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Pills } from "@/components/ui/pills";
import { useMe, useSignOut } from "@/lib/session";
import { useTheme, type Theme } from "@/lib/theme";

const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

/** Theme changes apply at once: there is nothing to save, so no Save button. */
export function AccountSettings() {
  const router = useRouter();
  const me = useMe();
  const signOut = useSignOut();
  const [theme, setTheme] = useTheme();

  return (
    <div className="flex max-w-[760px] flex-col gap-xl">
      <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Account</h1>
      <section className="flex flex-col gap-sm rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Signed in as</h2>
        <p className="text-base text-body">{me.data?.display_name}</p>
        <p className="font-mono text-sm text-charcoal">{me.data?.email}</p>
      </section>
      <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Theme</h2>
        <Pills label="Theme" options={THEMES} value={theme} onChange={setTheme} />
        <p className="text-sm text-charcoal">System follows your device setting. Stored in this browser only.</p>
      </section>
      <Button
        variant="outline"
        className="self-start"
        busy={signOut.isPending}
        onClick={() => signOut.mutate(undefined, { onSettled: () => router.replace("/sign-in") })}
      >
        Sign out
      </Button>
    </div>
  );
}

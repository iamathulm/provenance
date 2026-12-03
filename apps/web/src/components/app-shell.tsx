"use client";

import { Activity, ChartColumn, FileText, Menu, MessageSquare, Search, Settings, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useOperator } from "@/lib/operator";
import { useMe, useSignOut } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/lib/workspaces";

type Section = { href: string; label: string; icon: LucideIcon };

function sections(workspaceId: string): Section[] {
  return [
    { href: `/w/${workspaceId}/chat`, label: "Chat", icon: MessageSquare },
    { href: `/w/${workspaceId}/documents`, label: "Documents", icon: FileText },
    { href: `/w/${workspaceId}/search`, label: "Search Explorer", icon: Search },
    { href: `/w/${workspaceId}/analytics`, label: "Analytics", icon: ChartColumn },
    { href: `/w/${workspaceId}/settings`, label: "Settings", icon: Settings },
  ];
}

function WorkspaceNav({ workspaceId, onNavigate }: { workspaceId: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const operator = useOperator();
  const links = operator.isSuccess
    ? [...sections(workspaceId), { href: "/operator", label: "Under the hood", icon: Activity }]
    : sections(workspaceId);
  return (
    <nav aria-label="Workspace" className="flex flex-col gap-xs p-lg">
      {links.map(({ href, label, icon: Icon }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-11 items-center gap-md rounded-full px-lg text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring",
              current ? "bg-action text-on-action" : "text-ink hover:bg-canvas",
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Authenticated frame: 60px nav bar, 240px bone sidebar (a sheet below 1024px), main region. */
export function AppShell({ workspace, children }: { workspace: Workspace; children: ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex h-[60px] shrink-0 items-center gap-sm border-b border-hairline bg-canvas px-md sm:gap-md sm:px-lg">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="icon" className="lg:hidden" aria-label="Open navigation">
              <Menu aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" aria-describedby={undefined} className="bg-surface-bone pt-xxxl">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <p className="px-xl text-sm font-semibold text-charcoal">{workspace.name}</p>
            <WorkspaceNav workspaceId={workspace.id} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <Link
          href="/workspaces"
          className="inline-flex min-h-11 items-center font-display text-xl font-bold tracking-[-0.3px] text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring"
        >
          Provenance
        </Link>
        <span aria-hidden="true" className="hidden text-stone sm:inline">
          /
        </span>
        <span className="hidden min-w-0 truncate text-sm font-semibold text-charcoal sm:inline">{workspace.name}</span>
        <div className="ml-auto flex shrink-0 items-center gap-md">
          <Link
            href="/account"
            aria-label="Account"
            title={me.data?.email}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-sm rounded-full text-sm text-charcoal underline-offset-4 outline-none hover:text-ink hover:underline focus-visible:ring-3 focus-visible:ring-ring md:justify-start"
          >
            <UserRound aria-hidden="true" className="size-5 md:hidden" />
            <span className="hidden md:inline">{me.data?.email}</span>
          </Link>
          {/* On phones Sign out lives on the Account page: the bar fits 320px with the account icon. */}
          <Button
            variant="ghost"
            className="hidden sm:inline-flex"
            busy={signOut.isPending}
            onClick={() => signOut.mutate(undefined, { onSettled: () => router.replace("/sign-in") })}
          >
            Sign out
          </Button>
        </div>
      </header>
      <div className="flex flex-1">
        <aside className="hidden w-[240px] shrink-0 border-r border-hairline bg-surface-bone lg:block">
          <WorkspaceNav workspaceId={workspace.id} />
        </aside>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

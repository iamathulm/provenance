"use client";

import { Activity, ChartColumn, FileText, Menu, MessageSquare, Search, Settings, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useOperator } from "@/lib/operator";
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

/**
 * Authenticated frame under the site bar: a 240px bone sidebar (a sheet with its own menu button
 * below 1024px, in a slim bar that names the workspace) and the main region.
 */
export function AppShell({ workspace, children }: { workspace: Workspace; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-sm border-b border-hairline bg-canvas px-md lg:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="icon" aria-label="Open navigation">
              <Menu aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" aria-describedby={undefined} className="bg-surface-bone pt-xxxl">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <p className="px-xl text-sm font-semibold text-charcoal">{workspace.name}</p>
            <WorkspaceNav workspaceId={workspace.id} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <span className="min-w-0 truncate text-sm font-semibold text-charcoal">{workspace.name}</span>
      </div>
      <div className="flex flex-1">
        <aside className="hidden w-[240px] shrink-0 border-r border-hairline bg-surface-bone lg:block">
          <p className="truncate px-xl pt-xl text-sm font-semibold text-charcoal">{workspace.name}</p>
          <WorkspaceNav workspaceId={workspace.id} />
        </aside>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

import { GithubMark } from "@/components/ui/github-mark";
import { cn } from "@/lib/utils";

export const REPO = "https://github.com/iamathulm/provenance";

/** The pill link to the source. The focus ring colours come from the surface it sits on. */
export function RepoButton({ className }: { className?: string }) {
  return (
    <a
      href={REPO}
      className={cn(
        "inline-flex h-12 items-center justify-center gap-sm rounded-full bg-surface-card px-xl text-base font-semibold text-ink outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-offset-2",
        className,
      )}
    >
      <GithubMark className="size-5" />
      View the Repo
    </a>
  );
}

/**
 * Lucide stand-ins for the Hugeicons the React Bits kit imports, so the app keeps one icon set.
 * The names match the kit's imports; brand marks (Figma, Notion, Slack, GitHub) appear only in
 * MagicBento's demo artwork, which Provenance never renders, and map to neutral icons.
 */
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Fingerprint,
  GitBranch,
  GitFork,
  Hash,
  KeyRound,
  NotebookPen,
  PenTool,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

type IconProps = { icon: LucideIcon; size?: number | string; strokeWidth?: number; className?: string };

export function HugeiconsIcon({ icon: Icon, size = 16, strokeWidth = 2, className }: IconProps) {
  return <Icon aria-hidden="true" size={size} strokeWidth={strokeWidth} className={className} />;
}

export const ArrowUpRight01Icon = ArrowUpRight;
export const ArrowDown01Icon = ChevronDown;
export const Tick02Icon = Check;
export const SparklesIcon = Sparkles;
export const GitBranchIcon = GitBranch;
export const Key01Icon = KeyRound;
export const FingerPrintIcon = Fingerprint;
export const GithubIcon = GitFork;
export const SlackIcon = Hash;
export const FigmaIcon = PenTool;
export const NotionIcon = NotebookPen;

import type { CardNavCta, CardNavItem } from "@/components/bits/CardNav";

const REPO = "https://github.com/iamathulm/provenance";

export type NavModel = { items: CardNavItem[]; cta: CardNavCta | "sign-out" };

const EVALUATION: CardNavItem = {
  label: "Evaluation",
  description: "Measured per collection, intervals included.",
  links: [{ label: "Evaluation report", href: `${REPO}/blob/main/docs/eval-report.md` }],
};

const SOURCE: CardNavItem = {
  label: "Source",
  description: "Open source, built on free tiers.",
  links: [
    { label: "Source on GitHub", href: REPO },
    { label: "Design brief", href: `${REPO}/blob/main/docs/requirements/DESIGN_BRIEF.md` },
  ],
};

/** The bar's menu cards and call to action for who is looking: a visitor, or a signed-in user. */
export function navModel(user: { email: string } | undefined, isOperator: boolean): NavModel {
  if (!user) {
    return {
      cta: { label: "Try the demo", href: "/sign-in" },
      items: [
        {
          label: "Product",
          description: "Cited answers over your own documents.",
          links: [
            { label: "Try the demo", href: "/sign-in" },
            { label: "Sign in", href: "/sign-in" },
          ],
        },
        EVALUATION,
        SOURCE,
      ],
    };
  }
  return {
    cta: "sign-out",
    items: [
      {
        label: "Your workspaces",
        description: user.email,
        links: [
          { label: "Workspaces", href: "/workspaces" },
          { label: "Account", href: "/account" },
          ...(isOperator ? [{ label: "Under the hood", href: "/operator" }] : []),
        ],
      },
      EVALUATION,
      SOURCE,
    ],
  };
}

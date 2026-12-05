"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useSyncExternalStore, type CSSProperties } from "react";

import CardNav, { type CardNavCta } from "@/components/bits/CardNav";
import { BrandName } from "@/components/motion/brand-name";
import { useOperator } from "@/lib/operator";
import { useMe, useSignOut } from "@/lib/session";

import { navModel } from "./site-nav-items";

// The kit's palette variables, pointed at design tokens: a solid cream bar, card tiles, the dark
// action for its call to action, the floating shadow only while open.
const TOKENS = {
  "--cn-panel": "var(--color-canvas)",
  "--cn-solid": "var(--color-canvas)",
  "--cn-edge": "var(--color-hairline)",
  "--cn-highlight": "transparent",
  "--cn-shadow": "var(--shadow-float)",
  "--cn-text": "var(--color-ink)",
  "--cn-muted": "var(--color-charcoal)",
  "--cn-hover": "var(--color-surface-bone)",
  "--cn-ring": "var(--color-ring-focus)",
  "--cn-tile": "var(--color-surface-card)",
  "--cn-tile-rim": "inset 0 0 0 1px var(--color-hairline)",
  "--cn-cta": "var(--color-action)",
  "--cn-cta-ink": "var(--color-on-action)",
  "--cn-cta-shadow": "none",
  "--cn-cta-hover": "brightness(1.1)",
} as CSSProperties;

const PUBLIC_PATHS = ["/", "/sign-in"];

const noSubscription = () => () => {};
/** False for the server render and the hydrating pass, true after: what the browser alone knows must wait. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

function Bar() {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const operator = useOperator(undefined, me.isSuccess);
  const signOut = useSignOut();
  // The session may already be loaded when a deferred Suspense boundary hydrates; the server never has it.
  const hydrated = useHydrated();
  const model = navModel(hydrated ? me.data : undefined, hydrated && operator.isSuccess);

  // Inside the app, wait for the session rather than flash "Try the demo" at someone signed in.
  const known = PUBLIC_PATHS.includes(pathname) || (hydrated && !me.isPending);
  let cta: CardNavCta | undefined;
  if (known && model.cta === "sign-out" && pathname === "/") {
    // On the landing page a signed-in visitor wants in; Sign out lives on the Account page.
    cta = { label: "Open workspaces", href: "/workspaces" };
  } else if (known && model.cta === "sign-out") {
    cta = {
      label: "Sign out",
      onClick: () => signOut.mutate(undefined, { onSettled: () => router.replace("/sign-in") }),
    };
  } else if (known && model.cta !== "sign-out" && pathname !== "/sign-in") {
    cta = model.cta;
  }

  return (
    <header className="sticky top-0 z-40 bg-canvas py-sm">
      <div className="wrap">
        <CardNav
          logo={<BrandName />}
          logoAlt="Provenance home"
          logoHref="/"
          ariaLabel="Site"
          theme="light"
          surface="solid"
          openOn="click"
          cardEffect="fade"
          bounce={0}
          intro={false}
          linkComponent={Link}
          cta={cta}
          items={model.items}
          style={TOKENS}
        />
      </div>
    </header>
  );
}

/**
 * One bar for every page: the wordmark goes home, the menu and the action follow who is signed in.
 * Suspense: the bar reads the URL, which only exists at request time; the placeholder holds its height.
 */
export function SiteNav() {
  return (
    <Suspense fallback={<div aria-hidden="true" className="h-[76px]" />}>
      <Bar />
    </Suspense>
  );
}

import { describe, expect, it } from "vitest";

import { navModel } from "./site-nav-items";

const labels = (model: ReturnType<typeof navModel>) => model.items.map((item) => item.label);
const links = (model: ReturnType<typeof navModel>, card: string) =>
  model.items.find((item) => item.label === card)?.links?.map((link) => link.label);

describe("navModel", () => {
  it("offers the demo and the public cards to a signed-out visitor", () => {
    const model = navModel(undefined, false);

    expect(model.cta).toEqual({ label: "Try the demo", href: "/sign-in" });
    expect(labels(model)).toEqual(["Product", "Evaluation", "Source"]);
    expect(links(model, "Product")).toEqual(["Try the demo", "Sign in"]);
  });

  it("swaps the product card for the user's workspaces and offers sign-out when signed in", () => {
    const model = navModel({ email: "maya@example.com" }, false);

    expect(model.cta).toBe("sign-out");
    expect(labels(model)).toEqual(["Your workspaces", "Evaluation", "Source"]);
    expect(model.items[0].description).toBe("maya@example.com");
    expect(links(model, "Your workspaces")).toEqual(["Workspaces", "Account"]);
  });

  it("adds Under the hood only for operators", () => {
    const operator = navModel({ email: "demo@provenance.local" }, true);

    expect(links(operator, "Your workspaces")).toEqual(["Workspaces", "Account", "Under the hood"]);
  });
});

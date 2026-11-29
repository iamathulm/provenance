import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { OfflineBanner } from "@/components/offline-banner";
import { networkError } from "@/lib/api/errors";
import { reportRequest } from "@/lib/online";

import { Button } from "./button";
import { CodeBlock } from "./code-block";
import { Pills } from "./pills";
import { StatusBadge } from "./status-badge";

describe("StatusBadge", () => {
  it("names the status in text, with a decorative icon", () => {
    const { container } = render(<StatusBadge status="ready" />);

    expect(screen.getByText("Indexed")).toBeDefined();
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it.each([
    ["queued", "Queued"],
    ["processing", "Processing"],
    ["partial", "Partial"],
    ["failed", "Failed"],
  ] as const)("labels %s as %s", (status, label) => {
    render(<StatusBadge status={status} />);

    expect(screen.getByText(label)).toBeDefined();
  });
});

describe("Button", () => {
  it("is busy, disabled and still named while busy", () => {
    render(
      <Button variant="primary" busy>
        Upload files
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Upload files" });

    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(true);
  });
});

function Modes() {
  const [value, setValue] = useState<"all" | "ready" | "failed">("all");
  return (
    <Pills
      label="Status"
      value={value}
      onChange={setValue}
      options={[
        { value: "all", label: "All" },
        { value: "ready", label: "Indexed" },
        { value: "failed", label: "Failed" },
      ]}
    />
  );
}

describe("Pills", () => {
  it("is a radio group that arrow keys move through", () => {
    render(<Modes />);
    const group = screen.getByRole("radiogroup", { name: "Status" });
    const all = screen.getByRole("radio", { name: "All" });

    expect(group).toBeDefined();
    expect(all.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(all, { key: "ArrowRight" });

    expect(screen.getByRole("radio", { name: "Indexed" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });
});

describe("OfflineBanner", () => {
  it("says changes are paused while offline", () => {
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => reportRequest(networkError()));

    expect(screen.getByRole("status").textContent).toBe(
      "You're offline. Changes are paused until the connection returns.",
    );
    act(() => reportRequest(null));
  });
});

describe("CodeBlock", () => {
  it("switches between tabs and shows the selected payload", () => {
    render(
      <CodeBlock
        label="Retrieval trace"
        tabs={[
          { id: "sql", label: "SQL", content: "SELECT 1" },
          { id: "scores", label: "Scores", content: "dense 0.82" },
        ]}
      />,
    );

    expect(screen.getByRole("tabpanel").textContent).toBe("SELECT 1");
    fireEvent.click(screen.getByRole("tab", { name: "Scores" }));

    expect(screen.getByRole("tab", { name: "Scores" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("dense 0.82");
  });
});

describe("primary actions", () => {
  it("only the chosen primary actions carry the star border", async () => {
    const { StarButton } = await import("@/components/motion/star-button");
    render(
      <>
        <StarButton tone="primary">Ask</StarButton>
        <Button variant="dark">Search</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "Ask" }).querySelector("canvas")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Search" }).querySelector("canvas")).toBeNull();
  });
});

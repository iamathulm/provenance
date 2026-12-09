import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Document } from "@/lib/documents";
import { networkError } from "@/lib/api/errors";
import { reportRequest } from "@/lib/online";
import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { DocumentDetail } from "./[documentId]/document-detail";
import { DocumentList } from "./document-list";
import { UploadDialog } from "./upload-dialog";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => reportRequest(null));
});

const WS = "ws-1";

function doc(id: string, filename: string, status: string, extra: Partial<Document["latest_version"]> = {}): Document {
  return {
    id,
    title: filename,
    filename,
    media_type: "application/pdf",
    created_at: "2026-11-28T00:00:00Z",
    searchable: status === "ready",
    active_version_id: status === "ready" ? `v-${id}` : null,
    protected: false,
    latest_version: {
      id: `v-${id}`,
      number: 1,
      status,
      stage: null,
      error_code: null,
      error_message: null,
      page_count: 3,
      chunk_count: 7,
      warnings: [],
      stored_file_id: `f-${id}`,
      created_at: "2026-11-28T00:00:00Z",
      completed_at: null,
      ...extra,
    },
  };
}

const DOCS = [
  doc("d1", "report.pdf", "ready"),
  doc("d2", "deck.pptx", "processing", { stage: "embedding" }),
  doc("d3", "broken.docx", "failed", { error_message: "The file could not be read." }),
];

/** Requests the page made, minus the signed-in-user lookup the upload dialog reads for its notice. */
function sent(calls: Request[]) {
  return calls.filter((call) => !new URL(call.url).pathname.endsWith("/v1/auth/me"));
}

describe("DocumentList on the shared demo account", () => {
  it("locks seeded demo documents: no replace or delete, a read-only label instead", () => {
    const seeded = { ...doc("d9", "runbook-battery-fault.txt", "ready"), protected: true };
    const own = doc("d10", "my-notes.txt", "ready");
    renderWithQuery(<DocumentList workspaceId={WS} documents={[seeded, own]} />);

    expect(screen.queryByLabelText("Replace runbook-battery-fault.txt")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete runbook-battery-fault.txt" })).toBeNull();
    expect(screen.getByText("Demo document, read-only")).toBeDefined();
    expect(screen.getByLabelText("Replace my-notes.txt")).toBeDefined();
    expect(screen.getByRole("button", { name: "Delete my-notes.txt" })).toBeDefined();
  });
});

describe("DocumentList", () => {
  it("shows each file with its type and real status", () => {
    renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);
    const row = screen.getByRole("listitem", { name: "report.pdf" });

    expect(within(row).getByText("Indexed")).toBeDefined();
    expect(within(row).getByText("PDF")).toBeDefined();
    expect(within(screen.getByRole("listitem", { name: "deck.pptx" })).getByText("Processing")).toBeDefined();
    expect(screen.getByText("1 of 3 files indexed")).toBeDefined();
  });

  it("filters by status and by name", () => {
    renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);

    fireEvent.click(screen.getByRole("radio", { name: "Failed" }));
    expect(screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["broken.docx"]);

    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    fireEvent.change(screen.getByLabelText("Search documents"), { target: { value: "deck" } });
    expect(screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["deck.pptx"]);
  });

  it("offers a labelled retry on failed rows and calls the API", async () => {
    const { calls } = mockApi({
      [`POST /v1/workspaces/${WS}/documents/d3/retry`]: () => json(202, DOCS[2]),
    });
    renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry indexing broken.docx" }));

    await waitFor(() => expect(sent(calls).map((c) => c.method)).toEqual(["POST"]));
    expect(screen.getByText("The file could not be read.")).toBeDefined();
  });

  it("offers no retry on a partly indexed file, which the API would refuse", () => {
    const partial = doc("d4", "scan.pdf", "partial", { warnings: [] });
    renderWithQuery(<DocumentList workspaceId={WS} documents={[partial]} />);

    expect(screen.queryByRole("button", { name: "Retry indexing scan.pdf" })).toBeNull();
  });

  it("announces a status change once", () => {
    const { rerender } = renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);
    const live = screen.getByTestId("document-announcer");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("");

    const ready = [DOCS[0], doc("d2", "deck.pptx", "ready"), DOCS[2]];
    rerender(<DocumentList workspaceId={WS} documents={ready} />);

    expect(live.textContent).toBe("deck.pptx: Indexed");
  });

  it("asks before deleting and then deletes", async () => {
    const { calls } = mockApi({
      [`DELETE /v1/workspaces/${WS}/documents/d1`]: () => new Response(null, { status: 202 }),
    });
    renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);

    fireEvent.click(screen.getByRole("button", { name: "Delete report.pdf" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Delete report.pdf? It is removed from search immediately.")).toBeDefined();
    expect(sent(calls)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(sent(calls).map((c) => c.method)).toEqual(["DELETE"]));
  });

  it("pauses upload and delete while offline", () => {
    renderWithQuery(<DocumentList workspaceId={WS} documents={DOCS} />);

    act(() => reportRequest(networkError()));

    expect(screen.getByRole("button", { name: "Delete report.pdf" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Upload documents" }).hasAttribute("disabled")).toBe(true);
  });

  it("explains supported formats and offers one upload action when empty", () => {
    renderWithQuery(<DocumentList workspaceId={WS} documents={[]} />);

    expect(screen.getByText(/PDF, DOCX, PPTX, TXT, CSV and XLSX up to 10 MB/)).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Upload documents" })).toHaveLength(1);
  });
});

describe("Documents read with OCR", () => {
  const READING = "This file is a scan, so it is being read with OCR. OCR files take longer to index.";
  const DONE = "Read with OCR, which takes longer to index. Check important wording against the original.";
  const note = (message: string) => [{ code: "ocr", message, anchor: null }];

  it("says on the file's own card that OCR takes longer, while reading and afterwards", () => {
    const reading = doc("d5", "module.pdf", "processing", { stage: "ocr 3/14", warnings: note(READING) });
    const read = doc("d6", "old-scan.pdf", "ready", { warnings: note(DONE) });
    renderWithQuery(<DocumentList workspaceId={WS} documents={[reading, read]} />);

    const card = screen.getByRole("listitem", { name: "module.pdf" });
    expect(within(card).getByText(READING)).toBeDefined();
    expect(within(card).getByText("ocr 3/14")).toBeDefined();
    expect(within(screen.getByRole("listitem", { name: "old-scan.pdf" })).getByText(DONE)).toBeDefined();
  });

  it("shows a failed file only its error, and other files no note", () => {
    const failed = doc("d7", "bad.pdf", "failed", { warnings: note(READING), error_message: "OCR could not read page 1." });
    renderWithQuery(<DocumentList workspaceId={WS} documents={[failed, DOCS[0]]} />);

    expect(screen.getByText("OCR could not read page 1.")).toBeDefined();
    expect(screen.queryByText(/OCR files take longer/)).toBeNull();
    expect(screen.queryByText(/Read with OCR/)).toBeNull();
  });

  it("heads a lone OCR note on the detail page as how the file was read, not as a warning", async () => {
    mockApi({
      [`GET /v1/workspaces/${WS}/documents/d1`]: () => json(200, doc("d1", "report.pdf", "ready", { warnings: note(DONE) })),
      [`GET /v1/workspaces/${WS}/documents/d1/chunks`]: () => json(200, []),
    });
    renderWithQuery(<DocumentDetail workspaceId={WS} documentId="d1" />);

    expect(await screen.findByText("How this file was read")).toBeDefined();
    expect(screen.getByText(DONE)).toBeDefined();
    expect(screen.queryByText("Extraction warnings")).toBeNull();
  });
});

describe("UploadDialog", () => {
  it("lists validation problems before sending anything", () => {
    const { calls } = mockApi({});
    renderWithQuery(<UploadDialog workspaceId={WS} existing={[]} open onOpenChange={() => {}} />);

    fireEvent.change(screen.getByLabelText("Choose files"), {
      target: { files: [new File(["x"], "photo.png")] },
    });

    expect(screen.getByText("PDF, DOCX, PPTX, TXT, CSV or XLSX only")).toBeDefined();
    expect(screen.getByRole("button", { name: "Upload files" }).hasAttribute("disabled")).toBe(true);
    expect(sent(calls)).toHaveLength(0);
  });

  it("shows a server rejection on the file's row", async () => {
    const send = vi.fn(async () => apiError(422, "unsupported_type", "This file type is not supported."));
    const dialog = renderWithQuery(
      <UploadDialog workspaceId={WS} existing={[]} open onOpenChange={() => {}} upload={send} />,
    );

    fireEvent.change(screen.getByLabelText("Choose files"), {
      target: { files: [new File(["x"], "renamed.pdf")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload files" }));

    expect(await screen.findByText("This file type is not supported.")).toBeDefined();
    expect(dialog.container).toBeDefined();
  });
});

describe("UploadDialog on the shared demo account", () => {
  it("warns the demo user that the demo account is shared", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u1", email: "demo@provenance.local", display_name: "Demo User" }) });
    renderWithQuery(<UploadDialog workspaceId={WS} existing={[]} open onOpenChange={() => {}} />);

    expect(await screen.findByText(/shared demo account/)).toBeDefined();
  });

  it("does not warn a regular user", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u2", email: "ana@example.com", display_name: "Ana" }) });
    renderWithQuery(<UploadDialog workspaceId={WS} existing={[]} open onOpenChange={() => {}} />);
    await screen.findByText("Upload documents");

    expect(screen.queryByText(/shared demo account/)).toBeNull();
  });
});

describe("DocumentDetail", () => {
  it("shows anchors and chunks, and opens the original through a signed link", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    mockApi({
      [`GET /v1/workspaces/${WS}/documents/d1`]: () => json(200, DOCS[0]),
      [`GET /v1/workspaces/${WS}/documents/d1/chunks`]: () =>
        json(200, [
          {
            id: "c1",
            ordinal: 0,
            text: "Land within 90 seconds.",
            token_count: 5,
            anchor: { kind: "page", label: "p. 2", page: 2, slide: null, section_path: null, sheet: null, row_start: null, row_end: null },
          },
        ]),
      [`POST /v1/workspaces/${WS}/files/f-d1/link`]: () =>
        json(200, { url: `/v1/workspaces/${WS}/files/f-d1/raw?expires=1&signature=ab`, expires_at: "2026-11-29T00:00:00Z" }),
    });
    renderWithQuery(<DocumentDetail workspaceId={WS} documentId="d1" />);

    expect(await screen.findByRole("heading", { name: "report.pdf" })).toBeDefined();
    expect(await screen.findByText("p. 2")).toBeDefined();
    expect(screen.getByText("Land within 90 seconds.")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Open original" }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        `/api/v1/workspaces/${WS}/files/f-d1/raw?expires=1&signature=ab`,
        "_blank",
        "noopener",
      ),
    );
  });
});

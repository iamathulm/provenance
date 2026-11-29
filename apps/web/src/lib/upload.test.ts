import { describe, expect, it } from "vitest";

import { MAX_UPLOAD_BYTES, validateFiles } from "./upload";

function file(name: string, size = 10): File {
  return new File([new Uint8Array(size)], name);
}

describe("validateFiles", () => {
  it("accepts supported types within the size limit", () => {
    const [report, sheet] = validateFiles([file("report.pdf"), file("Sales.XLSX")], []);

    expect(report.error).toBeUndefined();
    expect(sheet.error).toBeUndefined();
  });

  it("explains each rejection per file", () => {
    const results = validateFiles(
      [
        file("photo.png"),
        file("big.pdf", MAX_UPLOAD_BYTES + 1),
        file("notes.txt"),
        file("notes.txt"),
      ],
      [],
    );

    expect(results.map((r) => r.error)).toEqual([
      "PDF, DOCX, PPTX, TXT, CSV or XLSX only",
      "Larger than 10 MB",
      undefined,
      "Already in this upload",
    ]);
  });

  it("flags names already in the workspace", () => {
    const [result] = validateFiles([file("report.pdf")], ["report.pdf"]);

    expect(result.error).toBe("Already in this workspace. Use Replace on its row instead.");
  });
});

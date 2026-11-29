import { API_BASE } from "./api/client";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // the API's max_file_bytes
export const ACCEPT = ".pdf,.docx,.pptx,.txt,.csv,.xlsx";
const EXTENSIONS = new Set(ACCEPT.split(","));

export type Checked = { file: File; error?: string };

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/** Per-file problems the API would reject anyway, caught before any byte is sent. */
export function validateFiles(files: File[], existing: string[]): Checked[] {
  const seen = new Set<string>();
  const taken = new Set(existing);
  return files.map((file) => {
    let error: string | undefined;
    if (!EXTENSIONS.has(extension(file.name))) error = "PDF, DOCX, PPTX, TXT, CSV or XLSX only";
    else if (file.size > MAX_UPLOAD_BYTES) error = "Larger than 10 MB";
    else if (seen.has(file.name)) error = "Already in this upload";
    else if (taken.has(file.name)) error = "Already in this workspace. Use Replace on its row instead.";
    seen.add(file.name);
    return error ? { file, error } : { file };
  });
}

/** Sends one file; resolves with the API's response (any status), rejects only on network failure. */
export type Uploader = (path: string, file: File, onProgress: (fraction: number) => void) => Promise<Response>;

export const uploadFile: Uploader = (path, file, onProgress) =>
  new Promise((resolve, reject) => {
    // XMLHttpRequest, not fetch: only it reports upload progress.
    const request = new XMLHttpRequest();
    request.open("POST", `${API_BASE}${path}`);
    request.withCredentials = true;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () =>
      resolve(
        new Response(request.responseText, {
          status: request.status,
          headers: { "content-type": request.getResponseHeader("content-type") ?? "" },
        }),
      );
    request.onerror = () => reject(new TypeError("Network request failed"));
    const form = new FormData();
    form.append("file", file);
    request.send(form);
  });

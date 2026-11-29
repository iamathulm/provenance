import { describe, expect, it } from "vitest";

import { parseSse } from "./sse";

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(source: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of parseSse(source)) events.push(event);
  return events;
}

const BODY =
  'event: stage\ndata: {"stage": "searching"}\n\n' +
  'event: token\ndata: {"text": "Land within 90 seconds [S1]."}\n\n' +
  'event: final\ndata: {"id": "m1"}\n\n';

const EXPECTED = [
  { event: "stage", data: { stage: "searching" } },
  { event: "token", data: { text: "Land within 90 seconds [S1]." } },
  { event: "final", data: { id: "m1" } },
];

describe("parseSse", () => {
  it("parses whole events", async () => {
    expect(await collect(stream([BODY]))).toEqual(EXPECTED);
  });

  it("gives the same events when bytes arrive one at a time", async () => {
    expect(await collect(stream([...BODY]))).toEqual(EXPECTED);
  });

  it("accepts CRLF line endings and multi-line data", async () => {
    const body = 'event: token\r\ndata: {"text":\r\ndata: "two lines"}\r\n\r\n';

    expect(await collect(stream([body]))).toEqual([{ event: "token", data: { text: "two lines" } }]);
  });

  it("decodes characters split across chunks", async () => {
    const bytes = new TextEncoder().encode('event: token\ndata: {"text": "≥ 0.85"}\n\n');
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 27));
        controller.enqueue(bytes.slice(27));
        controller.close();
      },
    });

    expect(await collect(source)).toEqual([{ event: "token", data: { text: "≥ 0.85" } }]);
  });
});

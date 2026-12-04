import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import PromptBar from "./PromptBar";

type Props = Partial<React.ComponentProps<typeof PromptBar>>;

function Harness({ initial = "", ...props }: Props & { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <PromptBar value={value} onValueChange={setValue} {...props} />;
}

const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;

describe("PromptBar", () => {
  it("shows the controlled value and reports edits", () => {
    const onValueChange = vi.fn();
    render(<PromptBar value="Hello" onValueChange={onValueChange} />);

    expect(box().value).toBe("Hello");
    fireEvent.change(box(), { target: { value: "Hello there" } });

    expect(onValueChange).toHaveBeenCalledWith("Hello there");
  });

  it("sends the draft on Enter", () => {
    const onSend = vi.fn();
    render(<Harness initial="  Ask me  " onSend={onSend} />);

    fireEvent.keyDown(box(), { key: "Enter" });

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("adds a line on Shift+Enter instead of sending", () => {
    const onSend = vi.fn();
    render(<Harness initial="Ask me" onSend={onSend} />);

    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });

    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not send while an input method is composing", () => {
    const onSend = vi.fn();
    render(<Harness initial="こんにちは" onSend={onSend} />);

    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });

    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not send on the Enter that confirms a composition in Safari, which reports key code 229", () => {
    const onSend = vi.fn();
    render(<Harness initial="こんにちは" onSend={onSend} />);

    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });

    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends nothing for a blank draft", () => {
    const onSend = vi.fn();
    render(<Harness initial="   " onSend={onSend} sendLabel="Ask" />);

    fireEvent.keyDown(box(), { key: "Enter" });

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ask" }).hasAttribute("disabled")).toBe(true);
  });

  it("sends from the button once there is text", () => {
    const onSend = vi.fn();
    render(<Harness initial="Question" onSend={onSend} sendLabel="Ask" />);

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("caps the draft at the maximum length", () => {
    render(<Harness maxLength={2000} />);

    expect(box().maxLength).toBe(2000);
  });

  it("blocks sending when disabled, but leaves the draft editable", () => {
    const onSend = vi.fn();
    render(<Harness initial="Draft" disabled onSend={onSend} sendLabel="Ask" />);

    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(onSend).not.toHaveBeenCalled();
    expect(box().disabled).toBe(false);
    expect(box().value).toBe("Draft");
  });

  it("shows a stop mark while busy and ignores sends and clicks", () => {
    const onSend = vi.fn();
    render(<Harness initial="Draft" busy onSend={onSend} />);
    const button = screen.getByRole("button", { name: "Answering" });

    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(button);

    expect(onSend).not.toHaveBeenCalled();
    expect(button.getAttribute("data-busy")).toBe("");
  });

  it("hands the textarea to the page through a ref, so a step can focus it", () => {
    const inputRef = createRef<HTMLTextAreaElement>();
    render(<Harness inputRef={inputRef} />);

    expect(inputRef.current).toBe(box());
  });

  it("names the box and the send button for assistive tech", () => {
    render(<Harness label="Question" sendLabel="Ask" />);

    expect(screen.getByLabelText("Question")).toBe(box());
    expect(screen.getByRole("button", { name: "Ask" })).toBeDefined();
  });
});

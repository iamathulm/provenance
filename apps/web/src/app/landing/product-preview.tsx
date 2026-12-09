function Chip({ children }: { children: string }) {
  return (
    <span className="ml-xxs inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-hairline-strong bg-canvas px-xs align-baseline font-mono text-[11px] leading-none text-ink">
      {children}
    </span>
  );
}

/**
 * A still picture of the product's best moment: an answer whose every item carries a numbered
 * source chip, beside the passage the first chip opens. The text is real output from the demo corpus.
 * Decorative (the page's own text says the same), so it is hidden from assistive tech.
 */
export function ProductPreview() {
  return (
    <div
      data-testid="product-preview"
      aria-hidden="true"
      className="flex w-full flex-col overflow-hidden rounded-lg border border-hairline bg-canvas text-ink shadow-float md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]"
    >
      <div className="flex flex-col gap-lg p-xl">
        <p className="self-end rounded-lg bg-surface-bone px-lg py-md text-sm text-ink">
          When must a pilot land after a battery fault?
        </p>
        <ol className="flex list-decimal flex-col gap-xs pl-xl text-base leading-[1.7] text-body">
          <li>
            Land within 90 seconds at the nearest safe location<Chip>1</Chip>.
          </li>
          <li>
            Power the aircraft off before removing any battery<Chip>1</Chip>.
          </li>
          <li>
            Swap both batteries for fully charged packs before the next flight<Chip>2</Chip>.
          </li>
        </ol>
        <div className="flex flex-col gap-xs font-mono text-[11px] text-charcoal">
          <p className="font-sans text-xs font-semibold">Sources</p>
          <p>1 Runbook: In-flight battery fault · Immediate actions</p>
          <p>2 Runbook: In-flight battery fault · After landing</p>
        </div>
      </div>
      <div className="flex flex-col gap-md border-t border-hairline bg-surface-card p-xl md:border-t-0 md:border-l">
        <p className="text-lg leading-[1.33] font-semibold break-all text-ink">runbook-battery-fault.txt</p>
        <p className="font-mono text-[11px] text-charcoal">Runbook: In-flight battery fault · Immediate actions</p>
        <p className="rounded-md bg-surface-bone p-md text-sm leading-[1.5] text-body">
          <mark className="rounded-xs bg-highlight-citation px-xxs text-ink">
            Land within 90 seconds at the nearest safe location.
          </mark>{" "}
          Do not continue the mission, even if the remaining charge looks sufficient.
        </p>
      </div>
    </div>
  );
}

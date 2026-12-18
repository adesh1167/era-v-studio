import { Card } from "@/components/ui/Card";

/**
 * Shimmer skeleton matching the live StudioClient layout (HUD header,
 * 4-step briefing stepper, 8-column step panel, and 4-column order sidebar).
 */
export function StudioSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading studio"
      className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12"
    >
      {/* Studio HUD Header */}
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-foreground/10 pb-6 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <div className="h-3.5 w-28 animate-pulse rounded bg-foreground/10" />
          <div className="h-10 w-56 animate-pulse rounded-lg bg-foreground/10 sm:h-12" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="h-10 w-36 animate-pulse rounded-xl border border-primary-soft/25 bg-primary/10" />
          <div className="h-10 w-32 animate-pulse rounded-xl border border-foreground/10 bg-surface" />
        </div>
      </div>

      {/* 4-Step Briefing Stepper Bar */}
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={`rounded-xl border px-3.5 py-3 ${
              idx === 0
                ? "hud-active-border hud-glow-card"
                : "border-foreground/10 bg-surface/80"
            }`}
          >
            <div className="h-2.5 w-14 animate-pulse rounded bg-foreground/10" />
            <div className="mt-1.5 h-4 w-24 animate-pulse rounded bg-foreground/10" />
          </div>
        ))}
      </div>

      {/* Main Mission Console + Loadout Sidebar */}
      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Left 8 Columns: Step Panel */}
        <div className="lg:col-span-8">
          <Card variant="panel" className="p-5 sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="h-3 w-20 animate-pulse rounded bg-foreground/10" />
                <div className="h-6 w-48 animate-pulse rounded bg-foreground/10" />
              </div>
              <div className="h-5 w-5 animate-pulse rounded bg-foreground/10" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1].map((idx) => (
                <Card
                  key={idx}
                  variant={idx === 0 ? "active" : "inset"}
                  padding="none"
                  className="flex flex-col justify-between overflow-hidden"
                >
                  <div>
                    <div className="relative aspect-[16/9] w-full animate-pulse bg-foreground/5">
                      <div className="absolute top-2.5 left-2.5 h-5 w-24 rounded-full bg-foreground/10" />
                    </div>
                    <div className="space-y-2 p-4">
                      <div className="h-4 w-3/5 animate-pulse rounded bg-foreground/10" />
                      <div className="h-3 w-full animate-pulse rounded bg-foreground/10" />
                      <div className="h-3 w-4/5 animate-pulse rounded bg-foreground/10" />
                    </div>
                  </div>
                  <div className="border-t border-foreground/10 p-3.5">
                    <div className="h-8 w-full animate-pulse rounded-lg bg-foreground/10" />
                  </div>
                </Card>
              ))}
            </div>
          </Card>
        </div>

        {/* Right 4 Columns: Persistent Order Sidebar */}
        <Card
          as="aside"
          variant="panel"
          className="space-y-5 sm:p-6 lg:col-span-4"
        >
          <div className="flex items-center justify-between border-b border-foreground/10 pb-3">
            <div className="h-3.5 w-24 animate-pulse rounded bg-foreground/10" />
            <div className="h-3 w-10 animate-pulse rounded bg-foreground/10" />
          </div>

          {/* Selected Scene Preview */}
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 shrink-0 animate-pulse rounded-xl border border-foreground/15 bg-foreground/5" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-2.5 w-20 animate-pulse rounded bg-foreground/10" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-foreground/10" />
              <div className="h-2.5 w-20 animate-pulse rounded bg-foreground/10" />
            </div>
          </div>

          {/* Summary Rows */}
          <div className="space-y-2.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-xl border border-foreground/10 bg-background/70 px-3.5 py-2.5"
              >
                <div className="h-3.5 w-20 animate-pulse rounded bg-foreground/10" />
                <div className="h-3.5 w-24 animate-pulse rounded bg-foreground/10" />
              </div>
            ))}
          </div>

          {/* Credit Telemetry */}
          <div className="space-y-2.5 border-t border-foreground/10 pt-4">
            <div className="flex items-center justify-between">
              <div className="h-3 w-20 animate-pulse rounded bg-foreground/10" />
              <div className="h-3 w-12 animate-pulse rounded bg-foreground/10" />
            </div>
            <div className="flex items-center justify-between">
              <div className="h-3 w-12 animate-pulse rounded bg-foreground/10" />
              <div className="h-3 w-14 animate-pulse rounded bg-foreground/10" />
            </div>
            <div className="flex items-center justify-between border-t border-foreground/10 pt-2">
              <div className="h-4 w-20 animate-pulse rounded bg-foreground/10" />
              <div className="h-4 w-16 animate-pulse rounded bg-foreground/10" />
            </div>
          </div>

          {/* Primary Launch Button */}
          <div className="h-11 w-full animate-pulse rounded-xl bg-foreground/10" />
        </Card>
      </div>
    </div>
  );
}

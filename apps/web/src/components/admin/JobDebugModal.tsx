"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
} from "lucide-react";
import type {
  AdminJobDebugResponse,
  JobDebugTrace,
} from "@retro-studio/shared";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { Alert, Badge, Button } from "@/components/ui";
import { formatJobDate } from "@/lib/jobs";

type DebugTab = "overview" | "director" | "calls" | "context" | "raw";

interface JobDebugModalProps {
  jobId: string | null;
  onClose: () => void;
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function JobDebugModal({ jobId, onClose }: JobDebugModalProps) {
  const { adminFetch } = useAdmin();
  const [data, setData] = useState<AdminJobDebugResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRunIndex, setSelectedRunIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<DebugTab>("overview");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!jobId) {
      return;
    }

    let cancelled = false;
    async function loadTrace() {
      setLoading(true);
      setError(null);
      setData(null);
      setSelectedRunIndex(0);
      setActiveTab("overview");
      setCopied(false);

      try {
        const res = await adminFetch<AdminJobDebugResponse>(
          `/api/admin/jobs/${encodeURIComponent(jobId!)}/debug`
        );
        if (cancelled) return;
        setData(res);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load debug trace."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadTrace();
    return () => {
      cancelled = true;
    };
  }, [jobId, adminFetch]);

  const allRuns: JobDebugTrace[] = data
    ? [
        ...(data.latest ? [data.latest] : []),
        ...data.previousRuns,
      ]
    : [];
  const activeTrace = allRuns[selectedRunIndex] ?? null;

  const handleCopyJson = async () => {
    if (!activeTrace) return;
    try {
      await navigator.clipboard.writeText(formatJson(activeTrace));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write unavailable
    }
  };

  return (
    <AdminDialog
      open={Boolean(jobId)}
      onClose={onClose}
      title="Pipeline Debug Trace"
      subtitle={jobId ? `Job ID: ${jobId}` : undefined}
      maxWidthClass="max-w-5xl"
    >
      {loading ? (
        <div className="flex items-center gap-3 py-12 justify-center">
          <Loader2
            className="h-5 w-5 animate-spin text-primary"
            aria-hidden="true"
          />
          <span className="font-mono text-xs text-muted uppercase">
            Loading Firestore debug trace...
          </span>
        </div>
      ) : error ? (
        <Alert variant="error">{error}</Alert>
      ) : !activeTrace ? (
        <Alert variant="warning">
          No debug trace found in <code>debug_job_traces</code> for this job.
          (Jobs created before debug tracing was enabled do not have trace
          documents.)
        </Alert>
      ) : (
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {/* Top Bar: Run selector + Copy JSON */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-foreground/10 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {allRuns.map((run, idx) => {
                const isSelected = idx === selectedRunIndex;
                return (
                  <button
                    key={run.runId || idx}
                    type="button"
                    onClick={() => setSelectedRunIndex(idx)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                      isSelected
                        ? "border-primary-soft/50 bg-primary/15 text-primary-light"
                        : "border-foreground/10 bg-background/60 text-muted-soft hover:text-foreground"
                    }`}
                  >
                    {idx === 0 ? "Latest" : `Prev`} (Attempt #{run.attemptNumber}
                    ) &bull; {run.status}
                  </button>
                );
              })}
            </div>

            <Button variant="secondary" size="xs" onClick={handleCopyJson}>
              {copied ? (
                <Check className="h-3 w-3 text-success-pale" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copied ? "Copied JSON" : "Copy Full JSON"}</span>
            </Button>
          </div>

          {/* Section Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "director", label: "Prompt Director" },
                {
                  id: "calls",
                  label: `Image / Video (${activeTrace.imageGeneration.length + activeTrace.videoGeneration.length})`,
                },
                { id: "context", label: "Template & Prep" },
                { id: "raw", label: "Raw JSON" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tracking-wider uppercase transition ${
                  activeTab === tab.id
                    ? "border-primary-soft/45 bg-primary/15 text-primary-light"
                    : "border-foreground/10 bg-background/60 text-muted-soft hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Overview Tab */}
          {activeTab === "overview" ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4 rounded-xl border border-foreground/10 bg-background/70 p-3 text-xs">
                <div>
                  <div className="font-mono text-[10px] text-muted uppercase">
                    Status / Stage
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        activeTrace.status === "completed"
                          ? "success"
                          : activeTrace.status === "failed" ||
                              activeTrace.status === "dispatch_failed"
                            ? "secondary-outline"
                            : "primary-outline"
                      }
                      size="xs"
                    >
                      {activeTrace.status}
                    </Badge>
                    {activeTrace.dryRun ? (
                      <Badge variant="secondary" size="xs">
                        DRY RUN
                      </Badge>
                    ) : null}
                    <span className="font-mono text-foreground">
                      {activeTrace.failedStage ?? activeTrace.currentStage}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] text-muted uppercase">
                    Duration
                  </div>
                  <div className="mt-1 font-mono text-foreground">
                    {activeTrace.totalDurationMs !== undefined
                      ? `${(activeTrace.totalDurationMs / 1000).toFixed(2)}s`
                      : "In progress"}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] text-muted uppercase">
                    Template / Output
                  </div>
                  <div className="mt-1 font-mono text-foreground">
                    {activeTrace.templateId} &bull; {activeTrace.outputType}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] text-muted uppercase">
                    Refund State
                  </div>
                  <div className="mt-1 font-mono text-foreground">
                    {activeTrace.refundResult
                      ? `${activeTrace.refundResult.refunded ? "Refunded" : "Not refunded"} (${activeTrace.refundResult.creditsRefunded} CR)`
                      : "N/A"}
                  </div>
                </div>
              </div>

              {activeTrace.error ? (
                <div className="space-y-2 rounded-xl border border-secondary-soft/40 bg-secondary/10 p-3.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold text-secondary-light uppercase">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {activeTrace.error.name}: {activeTrace.error.message}
                    </span>
                  </div>
                  {activeTrace.error.status || activeTrace.error.code ? (
                    <div className="font-mono text-[11px] text-muted-soft">
                      Status: {activeTrace.error.status ?? "N/A"} &bull; Code:{" "}
                      {activeTrace.error.code ?? "N/A"}
                      {activeTrace.error.cause
                        ? ` • Cause: ${activeTrace.error.cause}`
                        : ""}
                    </div>
                  ) : null}
                  {activeTrace.error.body !== undefined ? (
                    <pre className="max-h-40 overflow-auto rounded-lg bg-background-alt p-2.5 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {formatJson(activeTrace.error.body)}
                    </pre>
                  ) : null}
                  {activeTrace.error.stack ? (
                    <pre className="max-h-48 overflow-auto rounded-lg bg-background-alt p-2.5 font-mono text-[11px] text-muted-soft whitespace-pre-wrap">
                      {activeTrace.error.stack}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              {activeTrace.dispatchDiagnostics ? (
                <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <div className="font-mono text-[10px] font-bold text-muted uppercase">
                    Dispatch Diagnostics
                  </div>
                  <pre className="max-h-40 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                    {formatJson(activeTrace.dispatchDiagnostics)}
                  </pre>
                </div>
              ) : null}

              <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                <div className="font-mono text-[10px] font-bold text-muted uppercase">
                  Runtime Config
                </div>
                {(() => {
                  const routedEvent = activeTrace.events.find(
                    (ev) =>
                      ev.stage === "image_generation" &&
                      typeof ev.details?.selectedImageModel === "string"
                  );
                  const usedImageModel =
                    activeTrace.imageGeneration[0]?.model ||
                    (typeof routedEvent?.details?.selectedImageModel === "string"
                      ? routedEvent.details.selectedImageModel
                      : null) ||
                    activeTrace.runtimeConfig.falImageModel ||
                    "N/A";
                  return (
                    <div className="grid gap-2 sm:grid-cols-2 font-mono text-[11px] text-muted-soft">
                      <div>AI_MOCK_MODE: {String(activeTrace.runtimeConfig.aiMockMode)}</div>
                      <div>Director Model: {activeTrace.runtimeConfig.geminiDirectorModel || "N/A"}</div>
                      <div className="text-foreground font-semibold">
                        Used Image Model: {usedImageModel}
                      </div>
                      <div>
                        Video Model: {activeTrace.runtimeConfig.falVideoModel || "N/A"} ({activeTrace.runtimeConfig.falVideoResolution || "N/A"})
                      </div>
                      <div>
                        Solo Replace Model: {activeTrace.runtimeConfig.falImageModel || "N/A"}
                      </div>
                      <div>
                        Addition / Couples Model: {activeTrace.runtimeConfig.falImageAdditionModel || "N/A"}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="space-y-2 rounded-xl border border-foreground/10 bg-background/70 p-3">
                <div className="font-mono text-[10px] font-bold text-muted uppercase">
                  Timeline Events ({activeTrace.events.length})
                </div>
                <div className="space-y-1.5">
                  {activeTrace.events.map((ev, idx) => (
                    <div
                      key={`${ev.stage}-${ev.timestamp}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-foreground/5 bg-surface/60 px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            ev.status === "completed"
                              ? "success"
                              : ev.status === "failed"
                                ? "secondary-outline"
                                : "primary-outline"
                          }
                          size="xs"
                        >
                          {ev.status}
                        </Badge>
                        <span className="text-foreground">{ev.stage}</span>
                        {ev.durationMs !== undefined ? (
                          <span className="text-muted">({ev.durationMs}ms)</span>
                        ) : null}
                      </div>
                      <span className="text-muted">
                        {formatJobDate(ev.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* Prompt Director Tab */}
          {activeTab === "director" ? (
            !activeTrace.promptDirector ? (
              <Alert variant="warning">
                Prompt Director did not execute or record a trace for this run.
              </Alert>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4 rounded-xl border border-foreground/10 bg-background/70 p-3 font-mono text-xs">
                  <div>
                    <div className="text-[10px] text-muted uppercase">Model</div>
                    <div className="mt-0.5 text-foreground">
                      {activeTrace.promptDirector.model} (temp{" "}
                      {activeTrace.promptDirector.temperature})
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted uppercase">
                      Latency
                    </div>
                    <div className="mt-0.5 text-foreground">
                      {activeTrace.promptDirector.latencyMs}ms
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted uppercase">
                      Valid Upload
                    </div>
                    <div className="mt-0.5 text-foreground">
                      {activeTrace.promptDirector.parsedResult
                        ? String(activeTrace.promptDirector.parsedResult.validUpload)
                        : "Parse failed"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted uppercase">
                      Resolved Slot
                    </div>
                    <div className="mt-0.5 text-foreground">
                      {activeTrace.promptDirector.parsedResult?.resolvedSlot ??
                        "N/A"}
                    </div>
                  </div>
                </div>

                {activeTrace.promptDirector.parsedResult?.rejectionReason ? (
                  <Alert variant="error">
                    Gatekeeper Rejection:{" "}
                    {activeTrace.promptDirector.parsedResult.rejectionReason}
                  </Alert>
                ) : null}

                <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <div className="font-mono text-[10px] font-bold text-muted uppercase">
                    Placement Directive
                  </div>
                  <pre className="font-mono text-[11px] text-foreground whitespace-pre-wrap">
                    {activeTrace.promptDirector.placementDirective}
                  </pre>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                    <div className="font-mono text-[10px] font-bold text-muted uppercase">
                      Target Faces ({activeTrace.promptDirector.targetFaces.length})
                    </div>
                    <pre className="max-h-44 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {formatJson(activeTrace.promptDirector.targetFaces)}
                    </pre>
                  </div>
                  <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                    <div className="font-mono text-[10px] font-bold text-muted uppercase">
                      Frozen Faces ({activeTrace.promptDirector.frozenFaces.length})
                    </div>
                    <pre className="max-h-44 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {formatJson(activeTrace.promptDirector.frozenFaces)}
                    </pre>
                  </div>
                </div>

                {activeTrace.promptDirector.parsedResult ? (
                  <div className="space-y-2 rounded-xl border border-foreground/10 bg-background/70 p-3">
                    <div className="font-mono text-[10px] font-bold text-muted uppercase">
                      Generated FLUX Prompts (
                      {activeTrace.promptDirector.parsedResult.fluxPrompts.length}
                      )
                    </div>
                    {activeTrace.promptDirector.parsedResult.fluxPrompts.map(
                      (p, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="font-mono text-[10px] text-primary-light">
                            fluxPrompts[{idx}]
                          </div>
                          <pre className="rounded-lg bg-background-alt p-2.5 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                            {p}
                          </pre>
                        </div>
                      )
                    )}
                    {activeTrace.promptDirector.parsedResult.klingPrompt ? (
                      <div className="space-y-1 pt-2">
                        <div className="font-mono text-[10px] text-primary-light">
                          klingPrompt
                        </div>
                        <pre className="rounded-lg bg-background-alt p-2.5 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                          {activeTrace.promptDirector.parsedResult.klingPrompt}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {activeTrace.promptDirector.usageMetadata ? (
                  <div className="space-y-1 rounded-xl border border-foreground/10 bg-background/70 p-3">
                    <div className="font-mono text-[10px] font-bold text-muted uppercase">
                      Gemini Token Usage
                    </div>
                    <pre className="font-mono text-[11px] text-muted-soft whitespace-pre-wrap">
                      {formatJson(activeTrace.promptDirector.usageMetadata)}
                    </pre>
                  </div>
                ) : null}

                <details className="rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <summary className="cursor-pointer font-mono text-xs font-bold text-muted-soft uppercase">
                    Context Payload (Sent to Gemini)
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                    {formatJson(activeTrace.promptDirector.contextPayload)}
                  </pre>
                </details>

                <details className="rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <summary className="cursor-pointer font-mono text-xs font-bold text-muted-soft uppercase">
                    Raw Gemini Response Text
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                    {activeTrace.promptDirector.rawResponseText ?? "null"}
                  </pre>
                </details>

                <details className="rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <summary className="cursor-pointer font-mono text-xs font-bold text-muted-soft uppercase">
                    Director System Prompt
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto font-mono text-[11px] text-muted-soft whitespace-pre-wrap">
                    {activeTrace.promptDirector.systemPrompt}
                  </pre>
                </details>
              </div>
            )
          ) : null}

          {/* Image / Video Calls Tab */}
          {activeTab === "calls" ? (
            <div className="space-y-4">
              {activeTrace.imageGeneration.length === 0 &&
              activeTrace.videoGeneration.length === 0 ? (
                <Alert variant="warning">
                  {activeTrace.dryRun
                    ? "Dry run job: stopped after Gemini Prompt Director; image and video generation were skipped."
                    : "No image or video generation calls recorded for this run."}
                </Alert>
              ) : null}

              {activeTrace.imageGeneration.map((call, idx) => (
                <div
                  key={`img-${call.kind}-${call.variationIndex}-${call.attempt}-${idx}`}
                  className="space-y-2.5 rounded-xl border border-foreground/10 bg-background/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="primary-outline" size="xs">
                        IMAGE #{call.variationIndex + 1} ({call.kind})
                      </Badge>
                      <span className="font-mono text-xs text-foreground">
                        Attempt #{call.attempt} &bull; {call.model}
                      </span>
                      {call.guardrailApplied ? (
                        <Badge variant="neutral" size="xs">
                          Guardrail Appended
                        </Badge>
                      ) : null}
                      {call.error ? (
                        <Badge variant="secondary-outline" size="xs">
                          Failed
                        </Badge>
                      ) : (
                        <Badge variant="success" size="xs">
                          OK ({call.latencyMs}ms)
                        </Badge>
                      )}
                    </div>
                    {call.uploadedUrl ? (
                      <a
                        href={call.uploadedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-primary-light hover:underline"
                      >
                        <span>Open Output</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>

                  {call.falRequestId ? (
                    <div className="font-mono text-[11px] text-muted">
                      falRequestId: {call.falRequestId}
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <div className="font-mono text-[10px] text-muted uppercase">
                      Final Prompt Sent
                    </div>
                    <pre className="rounded-lg bg-background-alt p-2 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {call.finalPrompt}
                    </pre>
                  </div>

                  {call.guardrailApplied ? (
                    <details>
                      <summary className="cursor-pointer font-mono text-[11px] text-muted-soft">
                        Director Prompt (Before Guardrail)
                      </summary>
                      <pre className="mt-1 rounded-lg bg-background-alt p-2 font-mono text-[11px] text-muted-soft whitespace-pre-wrap">
                        {call.directorPrompt}
                      </pre>
                    </details>
                  ) : null}

                  {call.error ? (
                    <Alert variant="error" className="py-2 text-xs">
                      {call.error.name}: {call.error.message}
                    </Alert>
                  ) : null}

                  <details>
                    <summary className="cursor-pointer font-mono text-[11px] text-muted-soft">
                      Request Payload &amp; Raw Response
                    </summary>
                    <pre className="mt-1 max-h-56 overflow-auto rounded-lg bg-background-alt p-2 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {formatJson({
                        requestPayload: call.requestPayload,
                        rawResponse: call.rawResponse ?? null,
                      })}
                    </pre>
                  </details>
                </div>
              ))}

              {activeTrace.videoGeneration.map((call, idx) => (
                <div
                  key={`vid-${call.clipIndex}-${call.attempt}-${idx}`}
                  className="space-y-2.5 rounded-xl border border-foreground/10 bg-background/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="primary-outline" size="xs">
                        VIDEO CLIP #{call.clipIndex + 1} ({call.durationSeconds}
                        s)
                      </Badge>
                      <span className="font-mono text-xs text-foreground">
                        Attempt #{call.attempt} &bull; {call.model}
                      </span>
                      {call.error ? (
                        <Badge variant="secondary-outline" size="xs">
                          Failed
                        </Badge>
                      ) : (
                        <Badge variant="success" size="xs">
                          OK ({call.latencyMs}ms)
                        </Badge>
                      )}
                    </div>
                    {call.remoteUrl ? (
                      <a
                        href={call.remoteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-primary-light hover:underline"
                      >
                        <span>Raw Clip</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>

                  {call.falRequestId ? (
                    <div className="font-mono text-[11px] text-muted">
                      falRequestId: {call.falRequestId}
                    </div>
                  ) : null}

                  {call.error ? (
                    <Alert variant="error" className="py-2 text-xs">
                      {call.error.name}: {call.error.message}
                    </Alert>
                  ) : null}

                  <details>
                    <summary className="cursor-pointer font-mono text-[11px] text-muted-soft">
                      Request Payload &amp; Raw Response
                    </summary>
                    <pre className="mt-1 max-h-56 overflow-auto rounded-lg bg-background-alt p-2 font-mono text-[11px] text-foreground whitespace-pre-wrap">
                      {formatJson({
                        requestPayload: call.requestPayload,
                        extractedLastFrameUrl: call.extractedLastFrameUrl ?? null,
                        rawResponse: call.rawResponse ?? null,
                      })}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          ) : null}

          {/* Template & Prep Tab */}
          {activeTab === "context" ? (
            <div className="space-y-4">
              <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                <div className="font-mono text-[10px] font-bold text-muted uppercase">
                  Image Prep ({activeTrace.imagePrep.length})
                </div>
                <pre className="max-h-48 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                  {formatJson(activeTrace.imagePrep)}
                </pre>
              </div>

              {activeTrace.postProcessing ? (
                <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                  <div className="font-mono text-[10px] font-bold text-muted uppercase">
                    FFmpeg Post-Processing
                  </div>
                  <pre className="max-h-48 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                    {formatJson(activeTrace.postProcessing)}
                  </pre>
                </div>
              ) : null}

              <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                <div className="font-mono text-[10px] font-bold text-muted uppercase">
                  Annotations Snapshot
                </div>
                <pre className="max-h-64 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                  {formatJson(activeTrace.annotationsSnapshot ?? null)}
                </pre>
              </div>

              <div className="space-y-1.5 rounded-xl border border-foreground/10 bg-background/70 p-3">
                <div className="font-mono text-[10px] font-bold text-muted uppercase">
                  Template Snapshot
                </div>
                <pre className="max-h-64 overflow-auto font-mono text-[11px] text-foreground whitespace-pre-wrap">
                  {formatJson(activeTrace.templateSnapshot ?? null)}
                </pre>
              </div>
            </div>
          ) : null}

          {/* Raw JSON Tab */}
          {activeTab === "raw" ? (
            <pre className="max-h-[60vh] overflow-auto rounded-xl border border-foreground/10 bg-background-alt p-3 font-mono text-[11px] text-foreground whitespace-pre-wrap">
              {formatJson(activeTrace)}
            </pre>
          ) : null}
        </div>
      )}
    </AdminDialog>
  );
}

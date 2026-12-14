"use client";
import React, { useEffect, useRef, useState } from 'react';
import { useStudio } from '@/lib/context/StudioContext';
import { workspaceFetchFor } from '@/lib/workspaces/client';
import { DEFAULT_TAG_MODEL, publicTagModels } from '@/lib/tagPreview/models';
import { askErrorMessage, pendingAsk, type AskView } from '@/lib/askModel/types';
import { Button } from '@/components/ui/button';
type Props = { kind: 'gallery' | 'jobs'; targetId: string; outputs?: { outputId: string; type: string }[] };
export default function MobileAskModel(props: Props) {
  const { activeWorkspaceId } = useStudio();
  return <Target key={`${activeWorkspaceId}:${props.kind}:${props.targetId}`} {...props} workspaceId={activeWorkspaceId || ''} />;
}
function Target({ kind, targetId, outputs = [], workspaceId }: Props & { workspaceId: string }) {
  const [selected, setSelected] = useState(outputs[0]?.outputId || '');
  const outputId = kind === 'jobs' ? (outputs.find(output => output.outputId === selected)?.outputId || outputs[0]?.outputId || '') : '';
  return <section className="space-y-3 rounded-lg border border-border p-3" aria-label="Ask model">
    <div><h2 className="font-medium">Ask model</h2><p className="text-xs text-muted-foreground">Ask about this image or video cover. No tag dictionary or generation prompt is sent. Tags will not change.</p></div>
    {outputs.length > 1 ? <label className="block text-sm">Output<select aria-label="Ask model output" value={outputId} onChange={event => setSelected(event.target.value)} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2">{outputs.map((output, i) => <option key={output.outputId} value={output.outputId}>Output {i + 1} · {output.type}</option>)}</select></label> : null}
    <Question key={outputId} kind={kind} targetId={targetId} outputId={outputId} workspaceId={workspaceId} />
  </section>;
}
function Question({ kind, targetId, outputId, workspaceId }: { kind: 'gallery' | 'jobs'; targetId: string; outputId: string; workspaceId: string }) {
  const [question, setQuestion] = useState('');
  const [model, setModel] = useState<string>(DEFAULT_TAG_MODEL);
  const [run, setRun] = useState<AskView | null>(null);
  const [loading, setLoading] = useState(true); const [writing, setWriting] = useState(false);
  const [error, setError] = useState(''); const [refreshError, setRefreshError] = useState('');
  const mounted = useRef(true), restored = useRef(false), busy = useRef(false), generation = useRef(0);
  const request = useRef<{ key: string; signature: string } | null>(null);
  const fetcher = useRef(workspaceFetchFor(workspaceId));
  const endpoint = `/api/mobile/ask-model/${kind}/${encodeURIComponent(targetId)}${outputId ? '?outputId=' + encodeURIComponent(outputId) : ''}`;
  useEffect(() => {
    mounted.current = true; const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = generation.current; let delay = 10000;
      try {
        const response = await fetcher.current(endpoint, { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
        if (!mounted.current || version !== generation.current) return;
        if (!response.ok || !data.success) { setRefreshError(askErrorMessage(data.code)); return; }
        setRun(data.run); setRefreshError('');
        if (!restored.current) { restored.current = true; if (data.run) { setQuestion(data.run.question); setModel(data.run.modelKey); } }
        if (data.run && pendingAsk(data.run.status)) delay = 2000;
      } catch { if (!controller.signal.aborted) setRefreshError('Could not refresh the request. Reconnecting…'); }
      finally { if (mounted.current) { setLoading(false); timer = setTimeout(poll, delay); } }
    };
    void poll(); return () => { mounted.current = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint]);
  const running = !!run && pendingAsk(run.status);
  const submit = async (cancel = false) => {
    if (busy.current || (cancel && !run)) return;
    busy.current = true; setWriting(true); setError(''); generation.current++;
    const signature = JSON.stringify([model, question]);
    if (!cancel && request.current?.signature !== signature) request.current = { key: crypto.randomUUID(), signature };
    try {
      const response = await fetcher.current(endpoint, { method: cancel ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cancel ? { id: run!.id } : { requestKey: request.current!.key, modelKey: model, question }) });
      const data = await response.json(); if (!mounted.current) return;
      if (!response.ok || !data.success) { setError(askErrorMessage(data.code)); return; }
      restored.current = true; generation.current++; setRun(data.run); request.current = null;
    } catch { if (mounted.current) setError('Connection lost. Retry safely or wait for the saved status.'); }
    finally { busy.current = false; if (mounted.current) setWriting(false); }
  };
  return <div className="space-y-3">
    <label className="block text-sm">Model<select aria-label="Ask model selection" value={model} disabled={loading || writing || running} onChange={event => setModel(event.target.value)} className="mt-1 min-h-11 w-full rounded border border-border bg-background px-2">{publicTagModels().map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <label className="block text-sm">Question<textarea aria-label="Question" value={question} maxLength={4000} rows={5} disabled={loading || writing || running} onChange={event => { restored.current = true; setQuestion(event.target.value); }} placeholder="Ask a question about the visible image…" className="mt-1 w-full resize-y rounded border border-border bg-background p-2 text-base" /></label>
    <p className="text-xs text-muted-foreground">{question.length}/4000 characters · English answers · One image, no chat history</p>
    {model === 'qwen3-vl-32b-runpod' ? <p className="text-xs text-muted-foreground">RunPod is billed while its worker is active, including startup.</p> : null}
    <div className="flex gap-2"><Button onClick={() => void submit()} disabled={loading || writing || running || !workspaceId || !question.trim()}>Run</Button>{running ? <Button variant="outline" disabled={writing} onClick={() => void submit(true)}>Cancel</Button> : null}</div>
    {loading || running ? <p role="status" className="text-sm">{loading ? 'Loading saved request…' : 'Working in the background. You can leave and return.'}</p> : null}
    {error || refreshError ? <p role="alert" className="text-sm text-red-400">{error || refreshError}</p> : null}
    {run ? <div className="space-y-2 border-t border-border pt-3" aria-label="Last model answer">
      <h3 className="text-sm font-medium">Last run · {publicTagModels().find(item => item.id === run.modelKey)?.label || 'Model'}</h3>
      <p className="text-xs text-muted-foreground">{new Date(run.createdAt).toLocaleString()}{run.durationMs !== null ? ` · ${(run.durationMs / 1000).toFixed(1)}s` : ''}</p>
      <p className="whitespace-pre-wrap break-words text-sm"><strong>Question: </strong>{run.question}</p>
      {run.stale ? <p className="text-sm text-amber-500">The source has changed since this request. Run again to check the current source.</p> : null}
      {run.status === 'completed' ? <div className="whitespace-pre-wrap break-words rounded bg-muted/40 p-3 text-sm" aria-label="Answer">{run.answer}</div> : null}
      {run.status === 'failed' ? <p role="alert" className="text-sm text-red-400">{askErrorMessage(run.errorCode)}</p> : null}
      {run.status === 'cancelled' ? <p className="text-sm">Cancelled. No tags were changed.</p> : null}
    </div> : null}
  </div>;
}

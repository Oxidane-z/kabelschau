// The checking engine did not start, stopped later, or could not check the design: what happened, and a way on.
export interface EngineShown { state: string; /** it had started, and failed later */ stopped: boolean; error: string; newer: boolean; again: () => void }

/** `what` cannot be shown or done for want of the engine; `still`, what can. */
export function EngineTrouble({ engine, what, still }: { engine: EngineShown; what: string; still: string }) {
  return <div className="muted pad" role="status">
    <p>{what}: the checking engine {engine.state === 'failed' ? (engine.stopped ? 'has stopped' : 'did not start') : 'could not check this design'} ({engine.error}). {still}</p>
    {engine.newer && <p>A newer version of the editor was published while this page was open, and the engine of this version is gone.
      Your work is saved in this browser before the page is reloaded.</p>}
    <button className="small" onClick={engine.again}>{engine.newer ? 'Reload the page' : 'Try again'}</button>
  </div>
}

'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// The canvas of a manual email workflow: drag a step up or down to move it, + adds a step in between.
import { ReactFlow, Background, Controls, Handle, Position, BaseEdge, EdgeLabelRenderer, getStraightPath, useNodesState, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { waitText, type WfStep } from '@/lib/workflows/client';

const W = 340, GAP = 124;
const LOOK = { email: ['✉', '#3b82f6'], wait: ['⏰', '#f59e0b'], remove: ['✕', '#ef4444'] } as const;
const hide = { opacity: 0 };

function StepNode({ data }: any) {
  const s: WfStep = data.step, [icon, color] = LOOK[s.kind];
  const title = s.kind === 'email' ? s.subject || 'Email (write a subject)' : s.kind === 'wait' ? waitText(s.wait_minutes, s.workdays) : 'Remove from Workflow';
  const todo = (s.kind === 'email' && (!s.subject.trim() || !s.body.trim())) || (s.kind === 'wait' && !s.wait_minutes);
  return (
    <div role="button" tabIndex={0} aria-label={`Step ${data.n}: ${title}`} onKeyDown={(e) => { if (e.key === 'Enter') data.open(); }}
      style={{ width: W, minHeight: 68, padding: '12px 16px', borderRadius: 12, border: `2px solid ${data.on ? 'var(--acc)' : todo ? 'var(--warn)' : 'var(--line)'}`, background: 'var(--panel)', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 12, cursor: 'grab' }}>
      <Handle type="target" position={Position.Top} style={hide} />
      <span aria-hidden style={{ width: 36, height: 36, borderRadius: 9, background: color, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 16, flex: 'none' }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="mute" style={{ fontSize: 11 }}>{data.n}. {s.kind === 'email' ? 'Send Email' : s.kind === 'wait' ? 'Wait' : 'Stops all remaining steps'}{data.sent ? ` · ${data.sent} sent` : ''}</div>
        <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
      </div>
      {data.here ? <span className="badge b-good" title="People on this step now" style={{ textTransform: 'none' }}>{data.here} here</span> : null}
      <Handle type="source" position={Position.Bottom} style={hide} />
    </div>
  );
}
function EndNode({ data }: any) {
  return (
    <div style={{ width: W, padding: '12px 16px', borderRadius: 12, border: '2px solid var(--line)', background: 'var(--soft)', color: 'var(--ink)', textAlign: 'center', fontSize: 14, fontWeight: 600 }}>
      {data.top ? null : <Handle type="target" position={Position.Top} style={hide} />}
      {data.text}
      {data.top ? <Handle type="source" position={Position.Bottom} style={hide} /> : null}
    </div>
  );
}
function PlusEdge({ id, sourceX, sourceY, targetX, targetY, data }: any) {
  const [path, x, y] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: 'var(--line)', strokeWidth: 2 }} />
      <EdgeLabelRenderer>
        <div className="nodrag nopan" style={{ position: 'absolute', transform: `translate(-50%,-50%) translate(${x}px,${y}px)`, pointerEvents: 'all', zIndex: data.open ? 10 : 1 }}>
          {data.open ? (
            <div style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 10, background: 'var(--panel)', border: '1px solid var(--acc)', whiteSpace: 'nowrap' }}>
              <button className="btn sm" onClick={() => data.add('email')}>✉ Send Email</button>
              <button className="btn sm" onClick={() => data.add('wait')}>⏰ Wait</button>
              <button className="btn sm" title="Remove from Workflow" onClick={() => data.add('remove')}>✕ Remove</button>
              <button className="btn sm ghost" aria-label="Close" onClick={() => data.toggle()}>×</button>
            </div>
          ) : <button aria-label={`Add a step at place ${data.at + 1}`} title="Add a step" onClick={() => data.toggle()}
            style={{ width: 28, height: 28, borderRadius: 999, border: '1px solid var(--acc)', background: 'var(--accsoft)', color: 'var(--acc)', fontSize: 18, lineHeight: 1, cursor: 'pointer' }}>+</button>}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
const nodeTypes = { step: StepNode, end: EndNode }, edgeTypes = { plus: PlusEdge };

export function EmailWorkflowCanvas({ steps, setSteps, selected, select, here, sent, inPage }: {
  steps: WfStep[]; setSteps: (s: WfStep[]) => void; selected: string | null; select: (id: string | null) => void; here: Record<string, number>; sent: Record<string, number>;
  inPage?: boolean; // more content below: the wheel scrolls the page, drag moves the canvas
}) {
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const laid = useMemo<Node[]>(() => [
    { id: 'start', type: 'end', position: { x: 0, y: 0 }, data: { top: true, text: 'People you add start here' }, draggable: false, selectable: false },
    ...steps.map((s, i) => ({ id: s.id, type: 'step', position: { x: 0, y: (i + 1) * GAP - 20 }, data: { step: s, n: i + 1, on: selected === s.id, here: here[s.id], sent: sent[s.id], open: () => select(s.id) } })),
    { id: 'end', type: 'end', position: { x: 0, y: (steps.length + 1) * GAP - 20 }, data: { text: 'Finished' }, draggable: false, selectable: false },
  ], [steps, selected, here, sent, select]);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(laid);
  useEffect(() => setNodes(laid), [laid, setNodes]);
  const edges = useMemo<Edge[]>(() => {
    const ids = ['start', ...steps.map((s) => s.id), 'end'];
    return ids.slice(0, -1).map((a, i) => ({ id: `e-${a}`, source: a, target: ids[i + 1], type: 'plus', data: {
      at: i, open: menu === i, toggle: () => setMenu(menu === i ? null : i),
      add: (kind: WfStep['kind']) => {
        const s: WfStep = { id: crypto.randomUUID(), kind, subject: '', body: '', wait_minutes: kind === 'wait' ? 1440 : 0 };
        setSteps([...steps.slice(0, i), s, ...steps.slice(i)]); setMenu(null); select(s.id);
      } } }));
  }, [steps, menu, setSteps, select]);
  return (
    <div ref={box} style={{ height: 'max(520px, calc(100vh - 330px))', width: '100%' }}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
        onNodeClick={(_, n) => { if (n.type === 'step') select(n.id); }} onPaneClick={() => { select(null); setMenu(null); }}
        onNodeDragStop={(_, n) => {
          // the new order is simply top to bottom
          const y = (s: WfStep, i: number) => (s.id === n.id ? n.position.y : (i + 1) * GAP - 20);
          const next = steps.map((s, i) => ({ s, y: y(s, i) })).sort((a, b) => a.y - b.y).map((x) => x.s);
          if (next.some((s, i) => s.id !== steps[i].id)) setSteps(next); else setNodes(laid);
        }}
        onInit={(f) => { const w = box.current?.clientWidth || 700, zoom = Math.min(1, (w - 24) / W); f.setViewport({ x: (w - W * zoom) / 2, y: 28, zoom }); }}
        minZoom={0.3} maxZoom={1.4} nodesConnectable={false} deleteKeyCode={null} panOnScroll={!inPage} zoomOnScroll={!inPage} preventScrolling={!inPage} proOptions={{ hideAttribution: true }}>
        <Background gap={20} size={1} color="var(--line)" /><Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

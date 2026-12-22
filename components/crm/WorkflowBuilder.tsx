'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ReactFlow, Background, Controls, Handle, Position, type Node, type Edge, BaseEdge, EdgeLabelRenderer, getBezierPath } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo, useCallback } from 'react';

type Step = { step: number; day: number; purpose?: string; subject?: string };
type StepCount = { waiting: number; active: number; sent: number; replied: number };

export type WorkflowBuilderProps = {
  steps: Step[];
  stepCounts: Record<number, StepCount>;
  leadsPerStep: Record<number, any[]>;
  stepFilter: number | null;
  setStepFilter: (v: number | null) => void;
  tplOpen: number | null;
  setTplOpen: (v: number | null) => void;
  onRemoveLead: (id: string, name: string) => void;
  completedCount: number;
  isStage?: boolean;
  renderTplEditor?: (step: Step, index: number) => React.ReactNode;
};

const COLORS = ['#3b82f6', '#22c55e', '#6366f1', '#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#f97316'];

function TriggerNode({ data }: { data: any }) {
  return (
    <div onClick={() => data.onClick?.()}
      style={{ cursor: 'pointer', padding: '14px 20px', borderRadius: 12, border: data.active ? '2px solid var(--acc)' : '2px solid var(--line)', background: data.active ? 'var(--accsoft)' : 'var(--panel)', display: 'flex', alignItems: 'center', gap: 14, width: 380, transition: 'all .15s' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 10, background: '#6366f1', color: '#fff', fontSize: 18, flexShrink: 0 }}>⚡</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>Add Trigger</div>
        <div style={{ fontSize: 12, opacity: .6 }}>Merchant enrolled into sequence</div>
      </div>
      <span style={{ background: 'rgba(255,255,255,.15)', borderRadius: 10, padding: '3px 12px', fontSize: 12, fontWeight: 600 }}>{data.count} people</span>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}

function WaitNode({ data }: { data: any }) {
  return (
    <div style={{ padding: '10px 20px', borderRadius: 10, border: '2px dashed var(--line)', background: 'var(--panel)', display: 'flex', alignItems: 'center', gap: 10, width: 380 }}>
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 8, background: '#f59e0b', color: '#fff', fontSize: 14, flexShrink: 0 }}>⏰</span>
      <span style={{ fontWeight: 600, fontSize: 13 }}>Wait {data.days} day{data.days === 1 ? '' : 's'}</span>
      <span style={{ fontSize: 12, opacity: .5 }}>· Drip</span>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}

function EmailNode({ data }: { data: any }) {
  const c: StepCount = data.counts || { waiting: 0, active: 0, sent: 0, replied: 0 };
  const leads: any[] = data.leads || [];
  const isOpen = data.isOpen;
  const color = COLORS[data.index % COLORS.length];

  return (
    <div style={{ width: 380, borderRadius: 12, border: data.active ? '2px solid var(--acc)' : '2px solid var(--line)', background: data.active ? 'var(--accsoft)' : 'var(--bg)', overflow: 'hidden', transition: 'all .15s' }}>
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <div onClick={() => data.onClick?.()}
        style={{ cursor: 'pointer', padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 10, background: color, color: '#fff', fontWeight: 700, fontSize: 14, flexShrink: 0 }}>✉</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{data.isStage ? `Email ${data.step}` : `Email ${data.step} — Day ${data.day}`}</div>
          <div style={{ fontSize: 12, opacity: .6 }}>{data.purpose || data.subject}</div>
        </div>
        {c.replied > 0 && <span style={{ fontSize: 11, background: 'var(--warn)', color: '#fff', borderRadius: 10, padding: '2px 10px', fontWeight: 600 }}>{c.replied} replied</span>}
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ flexShrink: 0, opacity: .4, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><path d="M4 6l4 4 4-4" /></svg>
      </div>
      {isOpen && (
        <div style={{ borderTop: '1px solid var(--line)' }}>
          {data.tplEditor}
          <div style={{ padding: '10px 20px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div style={{ background: 'var(--panel)', borderRadius: 8, padding: '8px 12px' }}>
              <div style={{ fontSize: 11, opacity: .5 }}>Waiting</div>
              <b style={{ fontSize: 16 }}>{c.waiting}</b>
            </div>
            <div style={{ background: 'var(--panel)', borderRadius: 8, padding: '8px 12px' }}>
              <div style={{ fontSize: 11, opacity: .5 }}>Active</div>
              <b style={{ fontSize: 16 }}>{c.active}</b>
            </div>
            <div style={{ background: 'var(--panel)', borderRadius: 8, padding: '8px 12px' }}>
              <div style={{ fontSize: 11, opacity: .5 }}>Sent</div>
              <b style={{ fontSize: 16 }}>{c.sent}</b>
            </div>
          </div>
          {leads.length > 0 && (
            <div style={{ padding: '0 20px 14px' }}>
              <div style={{ fontSize: 12, fontWeight: 600, opacity: .5, marginBottom: 6 }}>Leads at this step</div>
              <div style={{ display: 'grid', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                {leads.map((ld: any) => (
                  <div key={ld.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'var(--panel)', borderRadius: 6, fontSize: 13 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>{ld.business}</span>
                      <span style={{ marginLeft: 6, opacity: .5 }}>{ld.email}</span>
                    </div>
                    <span className={'badge ' + (({ not_started: '', active: 'b-good', replied: 'b-warn', completed: '', stopped: 'b-bad', opted_out: 'b-bad' } as any)[ld.status] || '')}>{ld.status}</span>
                    <button className="btn sm ghost" style={{ fontSize: 11, padding: '2px 8px', color: 'var(--bad)' }} onClick={(e) => { e.stopPropagation(); data.onRemove?.(ld.id, ld.business); }}>Remove</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {leads.length === 0 && (
            <div style={{ padding: '0 20px 14px', fontSize: 13, opacity: .5 }}>No leads at this step right now.</div>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}

function EndNode({ data }: { data: any }) {
  return (
    <div style={{ width: 380, padding: '12px 20px', borderRadius: 12, border: '2px solid var(--line)', background: 'var(--panel)', display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center' }}>
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 8, background: 'var(--bad)', color: '#fff', fontSize: 14 }}>✓</span>
      <span style={{ fontWeight: 600, fontSize: 14 }}>End Sequence</span>
      <span style={{ fontSize: 12, opacity: .5 }}>· {data.completedCount} completed</span>
    </div>
  );
}

function PeopleEdge({ id, sourceX, sourceY, targetX, targetY, data, ...rest }: any) {
  const [edgePath, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition: Position.Bottom, targetPosition: Position.Top });
  const count = data?.count ?? 0;
  const color = data?.color ?? 'var(--acc)';
  return (
    <>
      <BaseEdge id={id} path={edgePath} style={{ stroke: 'var(--line)', strokeWidth: 2 }} />
      {count > 0 && (
        <EdgeLabelRenderer>
          <div style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`, background: color, color: '#fff', fontSize: 11, fontWeight: 700, borderRadius: 10, padding: '2px 10px', lineHeight: '18px', pointerEvents: 'all' }}>
            {count} {count === 1 ? 'person' : 'people'}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { trigger: TriggerNode, wait: WaitNode, email: EmailNode, end: EndNode };
const edgeTypes = { people: PeopleEdge };

export function WorkflowBuilder({ steps, stepCounts, leadsPerStep, stepFilter, setStepFilter, tplOpen, setTplOpen, onRemoveLead, completedCount, isStage, renderTplEditor }: WorkflowBuilderProps) {
  const { nodes, edges } = useMemo(() => {
    const ns: Node[] = [];
    const es: Edge[] = [];
    let y = 0;
    const X = 0;
    const STEP_H = 100;
    const WAIT_H = 70;

    // Trigger
    ns.push({ id: 'trigger', type: 'trigger', position: { x: X, y }, data: { count: stepCounts[0]?.waiting ?? 0, active: stepFilter === 0, onClick: () => setStepFilter(stepFilter === 0 ? null : 0) }, draggable: false });
    let prevId = 'trigger';
    y += STEP_H;

    steps.forEach((st, i) => {
      const waitDays = i > 0 ? st.day - steps[i - 1].day : st.day > 1 ? st.day - 1 : 0;
      const c = stepCounts[st.step] || { waiting: 0, active: 0, sent: 0, replied: 0 };
      const total = c.waiting + c.active + c.sent + c.replied;
      const color = COLORS[i % COLORS.length];
      const isOpen = tplOpen === st.step;

      // Wait node
      if (waitDays > 0) {
        const waitId = `wait-${st.step}`;
        ns.push({ id: waitId, type: 'wait', position: { x: X, y }, data: { days: waitDays }, draggable: false });
        es.push({ id: `${prevId}-${waitId}`, source: prevId, target: waitId, type: 'people', data: {} });
        prevId = waitId;
        y += WAIT_H;
      }

      // Email node
      const emailId = `email-${st.step}`;
      const openH = isOpen ? 260 + (leadsPerStep[st.step]?.length || 0) * 32 : 0;
      ns.push({
        id: emailId, type: 'email', position: { x: X, y },
        data: {
          step: st.step, day: st.day, purpose: st.purpose, subject: st.subject, index: i, isStage,
          counts: c, leads: leadsPerStep[st.step] || [],
          active: stepFilter === st.step, isOpen,
          onClick: () => { setStepFilter(stepFilter === st.step ? null : st.step); setTplOpen(isOpen ? null : st.step); },
          onRemove: onRemoveLead,
          tplEditor: renderTplEditor?.(st, i),
        },
        draggable: false,
      });
      es.push({ id: `${prevId}-${emailId}`, source: prevId, target: emailId, type: 'people', data: { count: total, color } });
      prevId = emailId;
      y += STEP_H + openH;
    });

    // End node
    ns.push({ id: 'end', type: 'end', position: { x: X, y }, data: { completedCount }, draggable: false });
    es.push({ id: `${prevId}-end`, source: prevId, target: 'end', type: 'people', data: {} });

    return { nodes: ns, edges: es };
  }, [steps, stepCounts, leadsPerStep, stepFilter, tplOpen, completedCount, isStage, setStepFilter, setTplOpen, onRemoveLead, renderTplEditor]);

  const onNodesChange = useCallback(() => {}, []);

  return (
    <div style={{ height: Math.max(600, nodes.length * 110 + 200), width: '100%' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        panOnDrag={true}
        zoomOnScroll={true}
        minZoom={0.3}
        maxZoom={1.5}
        defaultViewport={{ x: 0, y: 0, zoom: 0.85 }}
      >
        <Background gap={20} size={1} color="var(--line)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

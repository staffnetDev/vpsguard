import { useState, useEffect, useCallback } from 'react';
import API from './api';

interface Agent {
  id: string; name: string; online: boolean;
}

interface Task {
  id: string; agent_id: string; name: string; command: string;
  schedule_type: string; schedule_value: number;
  status: string; last_run_at: string | null; last_result: string | null;
  run_count: number; created_at: string; updated_at: string;
  agent_name?: string; agent_status?: string;
}

interface TaskHistory {
  id: string; task_id: string; status: string; output: string;
  started_at: string; finished_at: string | null;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [viewHistory, setViewHistory] = useState<string | null>(null);
  const [history, setHistory] = useState<TaskHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Form fields
  const [formAgent, setFormAgent] = useState('');
  const [formName, setFormName] = useState('');
  const [formCommand, setFormCommand] = useState('');
  const [formScheduleType, setFormScheduleType] = useState<'minutes' | 'hours'>('minutes');
  const [formScheduleValue, setFormScheduleValue] = useState(60);
  const [formError, setFormError] = useState('');

  const fetchTasks = useCallback(async () => {
    try {
      const data = await API.fetch('/api/tasks');
      if (data && !data.error) setTasks(Array.isArray(data) ? data : []);
    } catch {}
    setLoading(false);
  }, []);

  const fetchAgents = useCallback(async () => {
    try {
      const data = await API.fetch('/api/agents');
      if (data && !data.error) setAgents(Array.isArray(data) ? data : []);
    } catch {}
  }, []);

  useEffect(() => {
    fetchTasks();
    fetchAgents();
    const i = setInterval(fetchTasks, 5000);
    return () => clearInterval(i);
  }, [fetchTasks, fetchAgents]);

  // Open create form
  const openCreate = () => {
    setEditTask(null);
    setFormAgent(agents.length > 0 ? agents[0].id : '');
    setFormName('');
    setFormCommand('exec:');
    setFormScheduleType('minutes');
    setFormScheduleValue(60);
    setFormError('');
    setShowForm(true);
  };

  // Open edit form
  const openEdit = (task: Task) => {
    setEditTask(task);
    setFormAgent(task.agent_id);
    setFormName(task.name);
    setFormCommand(task.command);
    setFormScheduleType(task.schedule_type as 'minutes' | 'hours');
    setFormScheduleValue(task.schedule_value);
    setFormError('');
    setShowForm(true);
  };

  // Submit form
  const submitForm = async () => {
    if (!formName.trim() || !formCommand.trim() || !formAgent) {
      setFormError('Name, command, and agent are required');
      return;
    }
    setFormError('');

    if (editTask) {
      const res = await API.fetch(`/api/tasks/${editTask.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: formName, command: formCommand,
          schedule_type: formScheduleType, schedule_value: formScheduleValue
        })
      });
      if (res && !res.error) {
        setShowForm(false);
        fetchTasks();
      } else {
        setFormError(res?.error || 'Failed to update');
      }
    } else {
      const res = await API.fetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          agent_id: formAgent, name: formName, command: formCommand,
          schedule_type: formScheduleType, schedule_value: formScheduleValue
        })
      });
      if (res && !res.error) {
        setShowForm(false);
        fetchTasks();
      } else {
        setFormError(res?.error || 'Failed to create');
      }
    }
  };

  // Delete task
  const deleteTask = async (id: string) => {
    if (!confirm('Delete this task?')) return;
    await API.fetch(`/api/tasks/${id}`, { method: 'DELETE' });
    fetchTasks();
  };

  // Execute task NOW
  const executeNow = async (id: string) => {
    await API.fetch(`/api/tasks/${id}/execute`, { method: 'POST' });
    // Wait a bit then refresh
    setTimeout(fetchTasks, 1000);
  };

  // View history
  const showTaskHistory = async (taskId: string) => {
    setViewHistory(taskId);
    setHistoryLoading(true);
    const data = await API.fetch(`/api/tasks/${taskId}/history`);
    if (Array.isArray(data)) setHistory(data);
    setHistoryLoading(false);
  };

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'badge-yellow',
      running: 'badge-yellow',
      completed: 'badge-green',
      failed: 'badge-red',
      stopped: 'badge-yellow',
    };
    return <span className={`badge ${colors[status] || 'badge-yellow'}`}>{status}</span>;
  };

  if (loading && tasks.length === 0) return (
    <div className="space-y-2">
      {[1,2,3].map(i => <div key={i} className="skeleton h-16 w-full" />)}
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold">Tasks</h2>
          <p className="text-sm text-[var(--text-secondary)]">{tasks.length} tasks</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z"/></svg>
          New Task
        </button>
      </div>

      {/* Task list */}
      <div className="space-y-2">
        {tasks.map(task => (
          <div key={task.id} className="card p-4" style={{ borderLeft: `3px solid ${task.status === 'completed' ? 'var(--green)' : task.status === 'failed' ? 'var(--red)' : 'var(--yellow)'}` }}>
            <div className="flex items-center justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium text-sm">{task.name}</span>
                  {statusBadge(task.status)}
                  <span className="text-xs text-[var(--text-secondary)]">
                    @ {task.agent_name || task.agent_id}
                  </span>
                </div>
                <div className="flex gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-mono">{task.command}</span>
                  <span>Every {task.schedule_value} {task.schedule_type}</span>
                  <span>Runs: {task.run_count}</span>
                  {task.last_run_at && <span>Last: {new Date(task.last_run_at).toLocaleString()}</span>}
                </div>
              </div>
              <div className="flex gap-1 shrink-0">
                <button className="btn btn-sm btn-primary" onClick={() => executeNow(task.id)} title="Execute now">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5v11l9-5.5Z"/></svg>
                </button>
                <button className="btn btn-sm" onClick={() => showTaskHistory(task.id)} title="History">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM1.5 8a6.5 6.5 0 1 1 13 0 6.5 6.5 0 0 1-13 0Z"/><path d="M8 4a.5.5 0 0 1 .5.5v3.295l2.147 2.147a.5.5 0 0 1-.707.708l-2.5-2.5A.5.5 0 0 1 7.5 8V4.5A.5.5 0 0 1 8 4Z"/></svg>
                </button>
                <button className="btn btn-sm" onClick={() => openEdit(task)} title="Edit">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Z"/></svg>
                </button>
                <button className="btn btn-sm btn-danger" onClick={() => deleteTask(task.id)} title="Delete">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75ZM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.748 1.748 0 0 1-1.741-1.575l-.66-6.6a.75.75 0 1 1 1.492-.15Z"/></svg>
                </button>
              </div>
            </div>
          </div>
        ))}
        {tasks.length === 0 && (
          <div className="text-center py-16" style={{ color: 'var(--text-secondary)' }}>
            No tasks yet. Click "New Task" to create one.
          </div>
        )}
      </div>

      {/* Create/Edit modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowForm(false)}>
          <div className="card p-6 w-[480px]" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold mb-4">{editTask ? 'Edit Task' : 'New Task'}</h3>

            <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Agent</label>
            <select value={formAgent} onChange={e => setFormAgent(e.target.value)} className="w-full mb-3 text-sm">
              <option value="">-- Select agent --</option>
              {agents.map(a => (
                <option key={a.id} value={a.id}>{a.name || a.id} {a.online ? '🟢' : '🔴'}</option>
              ))}
            </select>

            <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Task Name</label>
            <input placeholder="e.g., Check x-ui status" value={formName} onChange={e => setFormName(e.target.value)}
              className="w-full mb-3 text-sm" />

            <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Command</label>
            <input placeholder="e.g., exec:systemctl status x-ui" value={formCommand} onChange={e => setFormCommand(e.target.value)}
              className="w-full mb-3 text-sm font-mono" />

            <div className="flex gap-3 mb-4">
              <div className="flex-1">
                <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Schedule</label>
                <div className="flex gap-2">
                  <select value={formScheduleType} onChange={e => setFormScheduleType(e.target.value as 'minutes' | 'hours')}
                    className="text-sm w-24">
                    <option value="minutes">Minutes</option>
                    <option value="hours">Hours</option>
                  </select>
                  <input type="number" min="1" max="1440" value={formScheduleValue}
                    onChange={e => setFormScheduleValue(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-20 text-sm" />
                </div>
              </div>
            </div>

            {formError && <p className="text-sm mb-2" style={{ color: 'var(--red)' }}>{formError}</p>}

            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={submitForm}>
                {editTask ? 'Save' : 'Create'}
              </button>
              <button className="btn" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* History modal */}
      {viewHistory && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setViewHistory(null)}>
          <div className="card p-6 w-[640px] max-h-[80vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold">Execution History</h3>
              <button className="btn btn-sm" onClick={() => setViewHistory(null)}>✕</button>
            </div>

            {historyLoading ? (
              <div className="skeleton h-20 w-full" />
            ) : history.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No history yet</p>
            ) : (
              <div className="space-y-2">
                {history.map(h => (
                  <div key={h.id} className="p-3 rounded-lg" style={{ background: 'var(--surface)' }}>
                    <div className="flex items-center gap-2 mb-1">
                      {statusBadge(h.status)}
                      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {new Date(h.started_at).toLocaleString()}
                      </span>
                      {h.finished_at && (
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          → {new Date(h.finished_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                    {h.output && h.output !== '{}' && (
                      <pre className="text-xs font-mono mt-1 p-2 rounded max-h-40 overflow-auto"
                        style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}>
                        {(() => {
                          try {
                            const parsed = JSON.parse(h.output);
                            // Check if it's just a command_id link
                            if (parsed.command_id) return `Command ID: ${parsed.command_id}`;
                            return h.output;
                          } catch {
                            return h.output;
                          }
                        })()}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

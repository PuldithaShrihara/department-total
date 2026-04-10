import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
    Save, Plus, Trash2, CheckCircle, User, Calendar,
    FileText, ChevronRight, ChevronDown, Cloud, File, Lock
} from 'lucide-react';
import {
    migrateLegacyRdTasksToNested,
    applyAutoParentStatus,
    serializeRdMainTasksForApi,
    stableMainKey
} from '../../utils/rnd/rdTasks';
import { getAxiosErrorMessage } from '../utils/toastHelpers';

const AutoResizeTextarea = ({ value, onChange, placeholder, className, readOnly }) => {
    const textareaRef = React.useRef(null);

    useEffect(() => {
        if (textareaRef.current && value) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';
        }
    }, [value]);

    return (
        <textarea
            ref={textareaRef}
            value={value}
            onChange={onChange}
            readOnly={readOnly}
            placeholder={placeholder}
            rows="1"
            className={`w-full bg-transparent border-none focus:ring-0 resize-none overflow-hidden transition-all duration-200 whitespace-pre-wrap break-words leading-relaxed ${className}`}
            onInput={(e) => {
                e.target.style.height = 'auto';
                e.target.style.height = e.target.scrollHeight + 'px';
            }}
        />
    );
};

const createEmptySubtask = () => ({
    title: '',
    responsible: '',
    assignedEmployee: '',
    status: 'planning',
    remark: '',
    startDate: '',
    endDate: '',
    isDone: false
});

const createEmptyMainTask = () => ({
    clientKey: `c-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    title: '',
    status: 'planning',
    isManualStatusOverride: false,
    subtasks: []
});

const TEAM_MEMBERS = ['dr.priyal', 'ravi', 'nadeesha', 'thisara', 'dr.wijeratna'];
const canonicalMemberByLower = TEAM_MEMBERS.reduce((acc, name) => {
    acc[name.toLowerCase()] = name;
    return acc;
}, {});

const getMemberKey = (name) => (name || '').toString().trim().toLowerCase();

const normalizeMember = (name) => {
    const trimmed = (name || '').toString().trim();
    if (!trimmed) return '';
    return canonicalMemberByLower[getMemberKey(trimmed)] || trimmed;
};

const parseAssignedEmployees = (raw) => {
    if (!raw || typeof raw !== 'string') return [];
    return raw
        .split(/[,\n;]/g)
        .map((x) => normalizeMember(x))
        .filter(Boolean);
};

const serializeAssignedEmployees = (names) => (names || []).map((n) => n.trim()).filter(Boolean).join(', ');

const upsertMemberByKey = (current, member, shouldHave) => {
    const key = getMemberKey(member);
    const without = (current || []).filter((x) => getMemberKey(x) !== key);
    if (shouldHave) return [...without, member];
    return without;
};

const RnDSheet = ({
    planId,
    initialRdMainTasks = null,
    initialTasks = [],
    isNew = false,
    onSuccess,
    deptId,
    initialTitle = '',
    initialMonth = '',
    initialYear = new Date().getFullYear(),
    initialTarget = '',
    initialDescription = '',
    readOnly = false
}) => {
    const [planData, setPlanData] = useState({
        title: initialTitle,
        month: initialMonth,
        year: initialYear,
        target: initialTarget,
        description: initialDescription
    });

    const [mainTasks, setMainTasks] = useState([]);
    const [collapsedIds, setCollapsedIds] = useState(() => new Set());
    const [saving, setSaving] = useState(false);

    const [employeeDialog, setEmployeeDialog] = useState({
        open: false,
        mi: 0,
        si: 0,
        selected: [],
        otherDraft: ''
    });

    const closeEmployeeDialog = () => {
        setEmployeeDialog({
            open: false,
            mi: 0,
            si: 0,
            selected: [],
            otherDraft: ''
        });
    };

    const hydrateMains = useCallback((list) => {
        return (list || []).map((m) => ({
            ...m,
            clientKey: m.clientKey || (m._id ? String(m._id) : `c-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`),
            subtasks: (m.subtasks || []).map((s) => ({ ...createEmptySubtask(), ...s }))
        }));
    }, []);

    useEffect(() => {
        if (!isNew && planId) {
            setPlanData({
                title: initialTitle || '',
                month: initialMonth || '',
                year: initialYear || new Date().getFullYear(),
                target: initialTarget || '',
                description: initialDescription || ''
            });
            let fromNested;
            if (Array.isArray(initialRdMainTasks)) {
                fromNested = initialRdMainTasks.length > 0 ? initialRdMainTasks : [];
            } else {
                fromNested = migrateLegacyRdTasksToNested(initialTasks);
            }
            setMainTasks(hydrateMains(fromNested));
            setCollapsedIds(new Set());
        }
    }, [
        planId,
        isNew,
        initialTitle,
        initialMonth,
        initialYear,
        initialTarget,
        initialDescription,
        initialRdMainTasks,
        initialTasks,
        hydrateMains
    ]);

    useEffect(() => {
        if (isNew && !planId) {
            setMainTasks([createEmptyMainTask()]);
            setCollapsedIds(new Set());
        }
    }, [isNew, planId]);

    const updateMain = (mi, patch) => {
        if (readOnly) return;
        setMainTasks((prev) => {
            const next = [...prev];
            next[mi] = { ...next[mi], ...patch };
            return next;
        });
    };

    const updateSubtask = (mi, si, patch) => {
        if (readOnly) return;
        setMainTasks((prev) => {
            const next = [...prev];
            const main = { ...next[mi] };
            const subs = [...main.subtasks];
            subs[si] = { ...subs[si], ...patch };
            main.subtasks = subs;
            applyAutoParentStatus(main);
            next[mi] = main;
            return next;
        });
    };

    const setMainStatusManual = (mi, status) => {
        if (readOnly) return;
        setMainTasks((prev) => {
            const next = [...prev];
            next[mi] = {
                ...next[mi],
                status,
                isManualStatusOverride: true
            };
            return next;
        });
    };

    const clearManualOverride = (mi) => {
        if (readOnly) return;
        setMainTasks((prev) => {
            const next = [...prev];
            const main = { ...next[mi], isManualStatusOverride: false };
            applyAutoParentStatus(main);
            next[mi] = main;
            return next;
        });
    };

    const addMainTask = () => {
        if (readOnly) return;
        setMainTasks((prev) => [...prev, createEmptyMainTask()]);
    };

    const addSubtask = (mi) => {
        if (readOnly) return;
        const k = stableMainKey(mainTasks[mi], mi);
        setMainTasks((prev) => {
            const next = [...prev];
            const main = { ...next[mi] };
            main.subtasks = [...main.subtasks, createEmptySubtask()];
            next[mi] = main;
            return next;
        });
        setCollapsedIds((prev) => {
            const n = new Set(prev);
            n.delete(k);
            return n;
        });
    };

    const removeMainTask = (mi) => {
        if (readOnly) return;
        if (!window.confirm('Delete this main task and all its subtasks?')) return;
        setMainTasks((prev) => prev.filter((_, i) => i !== mi));
    };

    const removeSubtask = (mi, si) => {
        if (readOnly) return;
        setMainTasks((prev) => {
            const next = [...prev];
            const main = { ...next[mi] };
            main.subtasks = main.subtasks.filter((_, j) => j !== si);
            applyAutoParentStatus(main);
            next[mi] = main;
            return next;
        });
    };

    const toggleCollapsed = (m, mi) => {
        const k = stableMainKey(m, mi);
        setCollapsedIds((prev) => {
            const n = new Set(prev);
            if (n.has(k)) n.delete(k);
            else n.add(k);
            return n;
        });
    };

    const getStatusStyles = (status) => {
        switch (status) {
            case 'planning':
                return 'bg-slate-500/20 text-slate-300 border-slate-500/30';
            case 'developing':
                return 'bg-blue-500/20 text-blue-300 border-blue-500/30';
            case 'under review':
                return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
            case 'on hold':
                return 'bg-rose-500/20 text-rose-300 border-rose-500/30';
            case 'completed':
                return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
            default:
                return 'bg-white/5 text-slate-500 border-transparent';
        }
    };

    const parentRowClass = (m) => {
        const st = (m.status || '').toLowerCase();
        if (st === 'completed') {
            return 'bg-emerald-950/75 border-l-[3px] border-emerald-600/90 hover:bg-emerald-950/85';
        }
        if (st === 'developing') {
            return 'bg-slate-800/95 border-l-[3px] border-blue-500/60 hover:bg-slate-800';
        }
        return 'bg-slate-900/90 border-l-[3px] border-amber-700/50 hover:bg-slate-900';
    };

    const handleSave = async () => {
        if (readOnly) return;
        const filtered = mainTasks.filter(
            (m) =>
                (m.title || '').trim() ||
                (m.subtasks || []).some((s) => (s.title || '').trim())
        );
        const rdMainTasks = serializeRdMainTasksForApi(filtered);

        setSaving(true);
        const toastId = toast.loading('Saving...', { id: 'rd-save' });
        try {
            const token = localStorage.getItem('token');
            if (isNew) {
                const res = await axios.post(
                    'http://localhost:5000/api/plans',
                    {
                        ...planData,
                        rdMainTasks,
                        tasks: [],
                        department: deptId
                    },
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                toast.success('R&D Plan created successfully', { id: toastId });
                if (onSuccess) onSuccess(res.data);
            } else {
                const res = await axios.put(
                    `http://localhost:5000/api/plans/${planId}/tasks`,
                    { rdMainTasks, ...planData },
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                toast.success('R&D Plan updated successfully', { id: toastId });
                if (onSuccess) onSuccess(res.data);
            }
        } catch (err) {
            console.error('Error saving R&D plan:', err.response?.data || err.message);
            toast.error(getAxiosErrorMessage(err, 'Error saving plan'), { id: toastId });
        } finally {
            setSaving(false);
        }
    };

    const renderMainTitleCell = (m, mi) => (
        <div className="flex flex-col gap-1.5 min-w-[200px]">
            <input
                type="text"
                disabled={readOnly}
                className="w-full bg-black/25 border border-white/10 rounded-lg px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500/40 outline-none font-medium disabled:opacity-50"
                placeholder="Main task name"
                value={m.title || ''}
                onChange={(e) => updateMain(mi, { title: e.target.value })}
            />
            {!readOnly && (
                <button
                    type="button"
                    onClick={() => addSubtask(mi)}
                    className="text-left text-xs font-semibold text-sky-400 hover:text-sky-300 w-max underline-offset-2 hover:underline"
                >
                    + Add Subtask
                </button>
            )}
        </div>
    );

    return (
        <div className="flex flex-col h-full bg-[#020617]/50 rounded-[32px] overflow-hidden border border-white/5">
            <div className="p-4 border-b border-white/5 bg-white/[0.02] flex flex-col gap-4">
                <div className="flex justify-between items-center">
                    <div className="flex items-center gap-4">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-amber-900/40 rounded-lg border border-amber-700/30">
                                <Lock className="text-amber-200/90" size={18} />
                            </div>
                            <h4 className="text-sm font-black uppercase tracking-widest text-white">
                                {isNew ? 'Initialize New R&D Plan' : 'R&D Execution Sheet'}
                            </h4>
                        </div>

                        {!isNew && (
                            <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full">
                                <CheckCircle size={12} className="text-emerald-400" />
                                <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
                                    {mainTasks.filter(m => (m.title || '').trim()).length > 0
                                        ? `${mainTasks.filter(m => (m.title || '').trim() && (m.status || '').toLowerCase() === 'completed').length} / ${mainTasks.filter(m => (m.title || '').trim()).length} Tasks Completed`
                                        : 'No Tasks'}
                                </span>
                            </div>
                        )}
                    </div>
                    <div className="flex gap-3">
                        {!readOnly && (
                            <>
                                <button
                                    type="button"
                                    onClick={addMainTask}
                                    className="flex items-center gap-2 px-4 py-2 rounded-xl transition-all text-xs font-bold border border-white/25 bg-transparent text-slate-200 hover:bg-white/10 hover:border-white/35"
                                >
                                    <Plus size={14} /> Add Row
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="flex items-center gap-2 px-6 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl transition-all text-xs font-black shadow-lg shadow-amber-600/20"
                                >
                                    {saving ? 'Saving...' : (
                                        <>
                                            <Save size={14} /> {isNew ? 'Deploy Plan' : 'Update Sheet'}
                                        </>
                                    )}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-amber-500/5 rounded-2xl border border-amber-500/10 entrance-animation">
                    <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                            Plan title
                        </label>
                        <input
                            className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:border-amber-500/50 transition-all font-medium disabled:opacity-50"
                            placeholder="e.g. Next-Gen Product R&D"
                            value={planData.title}
                            onChange={(e) => setPlanData({ ...planData, title: e.target.value })}
                            disabled={readOnly}
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Month</label>
                        <select
                            className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:border-amber-500/50 transition-all font-medium disabled:opacity-50"
                            value={planData.month}
                            onChange={(e) => setPlanData({ ...planData, month: e.target.value })}
                            disabled={readOnly}
                        >
                            <option value="" className="bg-slate-900">
                                Select...
                            </option>
                            {[
                                'January',
                                'February',
                                'March',
                                'April',
                                'May',
                                'June',
                                'July',
                                'August',
                                'September',
                                'October',
                                'November',
                                'December'
                            ].map((mo) => (
                                <option key={mo} value={mo}>
                                    {mo}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Year</label>
                        <input
                            type="number"
                            className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:border-amber-500/50 transition-all font-medium disabled:opacity-50"
                            value={planData.year}
                            onChange={(e) => setPlanData({ ...planData, year: e.target.value })}
                            disabled={readOnly}
                        />
                    </div>
                </div>
            </div>

            <div className="flex-1 overflow-auto custom-scrollbar bg-[#05080f]">
                <table className="w-full text-left border-collapse min-w-[900px]">
                    <thead className="sticky top-0 z-20 bg-[#6b5d2e] shadow-sm">
                        <tr className="divide-x divide-white/15">
                            <th className="p-2.5 w-11 bg-[#5a4f26] text-center" aria-label="Expand or done" />
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide min-w-[220px]">
                                <div className="flex items-center gap-2">
                                    <File size={14} className="opacity-90" />
                                    <span>Task</span>
                                </div>
                            </th>
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide w-36">
                                <div className="flex items-center gap-2">
                                    <User size={14} className="opacity-90" />
                                    <span>Responsible</span>
                                </div>
                            </th>
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide w-36">
                                <div className="flex items-center gap-2">
                                    <Cloud size={14} className="opacity-90" />
                                    <span>Status</span>
                                </div>
                            </th>
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide min-w-[140px]">
                                <div className="flex items-center gap-2">
                                    <FileText size={14} className="opacity-90" />
                                    <span>Remark</span>
                                </div>
                            </th>
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide w-40">
                                <div className="flex items-center gap-2">
                                    <User size={14} className="opacity-90" />
                                    <span>Assigned employee</span>
                                </div>
                            </th>
                            <th className="p-2.5 text-[11px] font-bold text-white uppercase tracking-wide w-36">
                                <div className="flex items-center gap-2">
                                    <Calendar size={14} className="opacity-90" />
                                    <span>End date</span>
                                </div>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                        {mainTasks.map((m, mi) => {
                            const k = stableMainKey(m, mi);
                            const collapsed = collapsedIds.has(k);
                            const hasSubs = (m.subtasks || []).length > 0;

                            return (
                                <React.Fragment key={k}>
                                    <tr className={`group divide-x divide-white/[0.06] ${parentRowClass(m)}`}>
                                        <td className="p-1.5 align-middle text-center bg-black/20">
                                            <div className="flex flex-col items-center gap-0.5 py-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleCollapsed(m, mi)}
                                                    className={`p-1 rounded-md text-slate-300 hover:bg-white/10 ${!hasSubs ? 'opacity-30 cursor-default' : ''}`}
                                                    title={hasSubs ? (collapsed ? 'Expand' : 'Collapse') : 'No subtasks'}
                                                    disabled={!hasSubs}
                                                >
                                                    {collapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                                                </button>
                                                {!readOnly && (
                                                    <button
                                                        type="button"
                                                        onClick={() => removeMainTask(mi)}
                                                        className="p-1 text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-2.5 align-top">{renderMainTitleCell(m, mi)}</td>
                                        <td className="p-2.5 align-middle text-slate-500 text-sm text-center">—</td>
                                        <td className="p-2.5 align-top">
                                            <div className={`rounded-lg border transition-all ${getStatusStyles(m.status)}`}>
                                                <select
                                                    className="w-full bg-transparent border-none focus:ring-0 text-[11px] font-bold uppercase tracking-wider px-2 py-2 appearance-none cursor-pointer disabled:opacity-50"
                                                    value={m.status || 'planning'}
                                                    onChange={(e) => setMainStatusManual(mi, e.target.value)}
                                                    disabled={readOnly}
                                                >
                                                    <option value="planning" className="bg-slate-900 text-slate-300">
                                                        Planning
                                                    </option>
                                                    <option value="developing" className="bg-slate-900 text-blue-300">
                                                        Developing
                                                    </option>
                                                    <option value="under review" className="bg-slate-900 text-amber-300">
                                                        Under Review
                                                    </option>
                                                    <option value="on hold" className="bg-slate-900 text-rose-300">
                                                        On Hold
                                                    </option>
                                                    <option value="completed" className="bg-slate-900 text-emerald-300">
                                                        Completed
                                                    </option>
                                                </select>
                                            </div>
                                            {m.isManualStatusOverride && !readOnly && (
                                                <div className="mt-1 space-y-0.5">
                                                    <p className="text-[9px] font-bold text-amber-400/90 uppercase tracking-tighter">
                                                        Manual status
                                                    </p>
                                                    <button
                                                        type="button"
                                                        onClick={() => clearManualOverride(mi)}
                                                        className="text-[9px] font-black uppercase tracking-widest text-slate-500 hover:text-amber-300"
                                                    >
                                                        Follow subtasks
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-2.5 align-middle text-slate-500 text-sm">—</td>
                                        <td className="p-2.5 align-middle text-slate-500 text-sm">—</td>
                                        <td className="p-2.5 align-middle">
                                            <span className="text-slate-500 text-xs">mm/dd/yyyy</span>
                                        </td>
                                    </tr>
                                    {!collapsed &&
                                        (m.subtasks || []).map((s, si) => (
                                            (() => {
                                                const parentCompleted =
                                                    (m.status || '').toLowerCase() === 'completed';

                                                return (
                                                    <tr
                                                        key={s._id || `s-${mi}-${si}`}
                                                        className={`group divide-x divide-white/[0.06] ${parentCompleted ? 'bg-emerald-950/35 hover:bg-emerald-950/55' : 'bg-[#070b14] hover:bg-[#0a101c]'
                                                            }`}
                                                    >
                                                        <td className="p-1.5 align-middle text-center bg-black/35">
                                                            <div className="flex flex-col items-center gap-1 py-0.5">
                                                                {!readOnly && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => removeSubtask(mi, si)}
                                                                        className="p-0.5 text-slate-600 hover:text-rose-400 opacity-0 group-hover:opacity-100"
                                                                    >
                                                                        <Trash2 size={11} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="p-2 pl-4 align-top border-l-2 border-emerald-600/25 relative">
                                                            <AutoResizeTextarea
                                                                value={s.title}
                                                                readOnly={readOnly}
                                                                onChange={(e) => updateSubtask(mi, si, { title: e.target.value })}
                                                                className="text-[13px] text-slate-200 pl-2 py-1 pr-9"
                                                                placeholder="Subtask"
                                                            />
                                                            <button
                                                                type="button"
                                                                disabled={readOnly}
                                                                onClick={() =>
                                                                    updateSubtask(mi, si, { isDone: !s.isDone })
                                                                }
                                                                title={s.isDone ? 'Mark not done' : 'Mark done'}
                                                                className={`absolute top-2 right-2 w-5 h-5 rounded border flex items-center justify-center transition-all shrink-0 disabled:opacity-40 disabled:pointer-events-none ${s.isDone
                                                                        ? 'bg-emerald-600 border-emerald-500 text-white'
                                                                        : 'bg-white/5 border-slate-600'
                                                                    }`}
                                                            >
                                                                {s.isDone ? (
                                                                    <CheckCircle size={12} strokeWidth={2.5} />
                                                                ) : null}
                                                            </button>
                                                        </td>
                                                        <td className="p-1.5 align-top">
                                                            <AutoResizeTextarea
                                                                value={s.responsible}
                                                                readOnly={readOnly}
                                                                onChange={(e) =>
                                                                    updateSubtask(mi, si, { responsible: e.target.value })
                                                                }
                                                                className="text-[13px] text-slate-200 px-2 py-1"
                                                            />
                                                        </td>
                                                        <td className="p-1.5 align-top">
                                                            <span
                                                                className={`block text-[11px] font-bold uppercase tracking-wider bg-transparent pointer-events-none select-none ${parentCompleted ? 'text-emerald-300' : 'text-slate-300'
                                                                    }`}
                                                            >
                                                                -
                                                            </span>
                                                        </td>
                                                        <td className="p-1.5 align-top">
                                                            <AutoResizeTextarea
                                                                value={s.remark}
                                                                readOnly={readOnly}
                                                                onChange={(e) => updateSubtask(mi, si, { remark: e.target.value })}
                                                                className="text-[13px] text-slate-200 px-2 py-1"
                                                            />
                                                        </td>
                                                        <td className="p-1.5 align-top">
                                                            <div
                                                                className={`flex items-start gap-2 px-1 ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
                                                                onClick={() => {
                                                                    if (readOnly) return;
                                                                    setEmployeeDialog({
                                                                        open: true,
                                                                        mi,
                                                                        si,
                                                                        selected: parseAssignedEmployees(
                                                                            s.assignedEmployee
                                                                        ),
                                                                        otherDraft: ''
                                                                    });
                                                                }}
                                                            >
                                                                <User
                                                                    size={12}
                                                                    className="text-slate-500 shrink-0 mt-0.5"
                                                                />
                                                                <div className="flex-1">
                                                                    <div
                                                                        className="text-[12px] text-slate-200 leading-snug"
                                                                        title={serializeAssignedEmployees(
                                                                            parseAssignedEmployees(s.assignedEmployee)
                                                                        )}
                                                                    >
                                                                        {(() => {
                                                                            const selected =
                                                                                parseAssignedEmployees(
                                                                                    s.assignedEmployee
                                                                                );
                                                                            if (selected.length === 0) {
                                                                                return (
                                                                                    <span className="text-slate-500">—</span>
                                                                                );
                                                                            }
                                                                            return selected.join(', ');
                                                                        })()}
                                                                    </div>
                                                                    <div className="text-[9px] text-slate-500 uppercase tracking-wider mt-0.5">
                                                                        Select
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="p-1.5 align-top">
                                                            <input
                                                                type="date"
                                                                value={s.endDate}
                                                                disabled={readOnly}
                                                                onChange={(e) =>
                                                                    updateSubtask(mi, si, { endDate: e.target.value })
                                                                }
                                                                className="w-full bg-black/30 border border-white/10 rounded-md focus:ring-0 text-[12px] text-slate-200 px-2 py-1.5 [color-scheme:dark] disabled:opacity-50"
                                                            />
                                                        </td>
                                                    </tr>
                                                );
                                            })()
                                        ))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>

                {employeeDialog.open && (
                    <div
                        className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
                        onClick={closeEmployeeDialog}
                        role="dialog"
                        aria-modal="true"
                    >
                        <div
                            className="w-[560px] max-w-[95vw] bg-[#020617] border border-white/10 rounded-2xl p-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between gap-3 mb-3">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-amber-900/40 rounded-lg border border-amber-700/30">
                                        <User size={18} className="text-amber-200/90" />
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-black uppercase tracking-widest text-white">
                                            Assigned employee(s)
                                        </h4>
                                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mt-0.5">
                                            Pick one or more
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={closeEmployeeDialog}
                                    className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10"
                                    aria-label="Close"
                                >
                                    ×
                                </button>
                            </div>

                            {(() => {
                                const selectedEmployees = employeeDialog.selected || [];
                                const selectedKeys = new Set(
                                    selectedEmployees.map((x) => getMemberKey(x))
                                );
                                const otherSelected = selectedEmployees.filter(
                                    (x) => !canonicalMemberByLower[getMemberKey(x)]
                                );

                                const toggleMember = (member, shouldHave) => {
                                    setEmployeeDialog((prev) => ({
                                        ...prev,
                                        selected: upsertMemberByKey(prev.selected, member, shouldHave)
                                    }));
                                };

                                const addOtherFromDraft = () => {
                                    const normalized = normalizeMember(employeeDialog.otherDraft);
                                    if (!normalized) return;
                                    setEmployeeDialog((prev) => ({
                                        ...prev,
                                        selected: upsertMemberByKey(prev.selected, normalized, true),
                                        otherDraft: ''
                                    }));
                                };

                                return (
                                    <div className="max-h-[60vh] overflow-y-auto pr-1">
                                        <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
                                            Team members
                                        </div>
                                        <div className="space-y-1 mb-4">
                                            {TEAM_MEMBERS.map((member) => {
                                                const key = getMemberKey(member);
                                                const checked = selectedKeys.has(key);
                                                return (
                                                    <label
                                                        key={member}
                                                        className="flex items-center gap-2 text-[12px] text-slate-200 cursor-pointer select-none"
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            className="accent-emerald-500"
                                                            checked={checked}
                                                            onChange={(e) =>
                                                                toggleMember(member, e.target.checked)
                                                            }
                                                        />
                                                        <span className="truncate">{member}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>

                                        <div className="pt-3 border-t border-white/10">
                                            <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
                                                Other
                                            </div>
                                            {otherSelected.length > 0 && (
                                                <div className="space-y-1 mb-3">
                                                    {otherSelected.map((member) => {
                                                        const key = getMemberKey(member);
                                                        const checked = selectedKeys.has(key);
                                                        return (
                                                            <label
                                                                key={member}
                                                                className="flex items-center gap-2 text-[12px] text-slate-200 cursor-pointer select-none"
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    className="accent-emerald-500"
                                                                    checked={checked}
                                                                    onChange={(e) =>
                                                                        toggleMember(member, e.target.checked)
                                                                    }
                                                                />
                                                                <span className="truncate">{member}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={employeeDialog.otherDraft}
                                                    onChange={(e) =>
                                                        setEmployeeDialog((prev) => ({
                                                            ...prev,
                                                            otherDraft: e.target.value
                                                        }))
                                                    }
                                                    placeholder="+ Add other"
                                                    className="flex-1 bg-black/30 border border-white/10 rounded-md focus:ring-0 text-[12px] text-slate-200 px-2 py-1.5 [color-scheme:dark]"
                                                    onKeyDown={(e) => {
                                                        if (e.key !== 'Enter') return;
                                                        e.preventDefault();
                                                        addOtherFromDraft();
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={addOtherFromDraft}
                                                    className="px-3 py-1.5 text-xs font-bold rounded-md border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                                                >
                                                    Add
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="flex items-center justify-end gap-2 mt-4">
                                <button
                                    type="button"
                                    onClick={closeEmployeeDialog}
                                    className="px-4 py-2 rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 text-xs font-bold"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        updateSubtask(employeeDialog.mi, employeeDialog.si, {
                                            assignedEmployee: serializeAssignedEmployees(
                                                employeeDialog.selected
                                            )
                                        });
                                        closeEmployeeDialog();
                                    }}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg shadow-emerald-600/20"
                                >
                                    Save
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {mainTasks.length === 0 && (
                    <div className="p-12 text-center text-slate-500 text-sm font-medium">
                        No main tasks yet. Click <span className="text-sky-400">+ Add Row</span> to begin.
                    </div>
                )}
            </div>
        </div>
    );
};

export default RnDSheet;

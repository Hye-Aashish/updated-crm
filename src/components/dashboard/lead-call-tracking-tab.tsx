import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { format, addDays, subDays, parseISO } from 'date-fns'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
    PhoneCall,
    PhoneOff,
    PhoneMissed,
    PhoneIncoming,
    PhoneOutgoing,
    Clock,
    AlertTriangle,
    CheckCircle2,
    Search,
    RefreshCw,
    Download,
    ChevronLeft,
    ChevronRight,
    Users,
    History,
    Calendar,
    ArrowUpRight,
    Flame,
    MessageSquare,
    Sparkles,
    Filter,
    Mic,
    ListFilter,
    ChevronDown,
    ChevronUp
} from 'lucide-react'
import api from '@/lib/api-client'
import { useNavigate } from 'react-router-dom'
import { formatCurrency } from '@/lib/utils'

export interface LeadCallTrackingTabProps {
    agents?: any[]
    selectedAgentId?: string
    leadSource?: string
    pipelineStage?: string
    isPersonalView?: boolean
}

type QuickBucket =
    | 'all'
    | 'priority_scheduled'
    | 'followup_leads'
    | 'calls_0_today'
    | 'only_1_call'
    | 'calls_3_today'
    | 'calls_4_plus_today'
    | 'never_called'
    | 'not_picking_up'
    | 'overdue_followup'
    | 'no_followup_set'
    | 'has_recording'

type SortMode = 'problem_first' | 'most_calls_today' | 'most_calls_overall' | 'longest_idle'
type ViewMode = 'priority_leads' | 'call_records'

export function LeadCallTrackingTab({
    agents = [],
    selectedAgentId = 'all',
    leadSource = 'all',
    pipelineStage = 'all',
    isPersonalView = false
}: LeadCallTrackingTabProps) {
    const navigate = useNavigate()
    const [selectedDate, setSelectedDate] = useState<string>(() => {
        const ist = new Date(Date.now() + 330 * 60000)
        return ist.toISOString().slice(0, 10)
    })
    const [agentFilter, setAgentFilter] = useState<string>(selectedAgentId || 'all')
    const [searchQuery, setSearchQuery] = useState<string>('')
    const [bucket, setBucket] = useState<QuickBucket>('all')
    const [sortBy, setSortBy] = useState<SortMode>('problem_first')
    const [viewMode, setViewMode] = useState<ViewMode>('priority_leads')
    const [recordScope, setRecordScope] = useState<'day' | 'all'>('all')
    const [recordOutcomeFilter, setRecordOutcomeFilter] = useState<'all' | 'connected' | 'missed' | 'recording'>('all')
    const [showClosedSection, setShowClosedSection] = useState<boolean>(false)
    const [loading, setLoading] = useState<boolean>(true)
    const [report, setReport] = useState<any>(null)
    const [inspectLead, setInspectLead] = useState<any>(null)
    const [playingInlineId, setPlayingInlineId] = useState<string | null>(null)
    const [playingModalRecId, setPlayingModalRecId] = useState<string | null>(null)

    useEffect(() => {
        if (selectedAgentId) setAgentFilter(selectedAgentId)
    }, [selectedAgentId])

    const fetchTracking = useCallback(async () => {
        try {
            setLoading(true)
            const params = new URLSearchParams()
            params.set('date', selectedDate)
            if (agentFilter && agentFilter !== 'all') params.set('agentId', agentFilter)
            if (leadSource && leadSource !== 'all') params.set('leadSource', leadSource)
            if (pipelineStage && pipelineStage !== 'all') params.set('pipelineStage', pipelineStage)
            const res = await api.get(`/sales-analytics/lead-call-tracking?${params.toString()}`)
            setReport(res.data)
        } catch (err) {
            console.error('Failed to load lead call tracking:', err)
        } finally {
            setLoading(false)
        }
    }, [selectedDate, agentFilter, leadSource, pipelineStage])

    useEffect(() => {
        fetchTracking()
    }, [fetchTracking])

    const summary = report?.summary || {}
    const telecallers: any[] = report?.telecallerBreakdown || []
    const allLeadRows: any[] = report?.leads || []
    const allCallRecords: any[] = report?.callRecords || []

    const filteredLeads = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        const list = allLeadRows.filter((lead) => {
            if (q) {
                const matchText =
                    String(lead.name || '').toLowerCase().includes(q) ||
                    String(lead.company || '').toLowerCase().includes(q) ||
                    String(lead.phone || '').toLowerCase().includes(q) ||
                    String(lead.assignedToName || '').toLowerCase().includes(q) ||
                    String(lead.noFollowUpReason || '').toLowerCase().includes(q) ||
                    String(lead.lastNote || '').toLowerCase().includes(q)
                if (!matchText) return false
            }

            switch (bucket) {
                case 'priority_scheduled':
                    return lead.priorityTier === 'priority_scheduled'
                case 'followup_leads':
                    return !lead.isClosed && (lead.followupCallsOverall > 0 || lead.followupsDoneCount > 1)
                case 'calls_0_today':
                    return !lead.isClosed && lead.callsOnDay === 0
                case 'only_1_call':
                    return !lead.isClosed && lead.totalCalls === 1
                case 'calls_3_today':
                    return lead.callsOnDay === 3
                case 'calls_4_plus_today':
                    return lead.callsOnDay >= 4
                case 'never_called':
                    return !lead.isClosed && lead.totalCalls === 0
                case 'not_picking_up':
                    return !lead.isClosed && lead.isNotPickingUp
                case 'overdue_followup':
                    return !lead.isClosed && lead.isOverdueFollowup
                case 'no_followup_set':
                    return !lead.isClosed && lead.followupStatus === 'followup_not_scheduled'
                case 'has_recording':
                    return lead.recordingsCount > 0
                default:
                    return true
            }
        })

        return [...list].sort((a, b) => {
            if (sortBy === 'most_calls_today') {
                return b.callsOnDay - a.callsOnDay || b.totalCalls - a.totalCalls
            }
            if (sortBy === 'most_calls_overall') {
                return b.totalCalls - a.totalCalls || b.callsOnDay - a.callsOnDay
            }
            if (sortBy === 'longest_idle') {
                return (b.idleHours || 0) - (a.idleHours || 0)
            }
            // Default: Priority & Scheduled first, then idle hours
            return (
                (b.priorityScore || 0) - (a.priorityScore || 0) ||
                (b.idleHours || 0) - (a.idleHours || 0)
            )
        })
    }, [allLeadRows, searchQuery, bucket, sortBy])

    // Grouped Sections: Priority/Scheduled at TOP, Follow-ups BELOW, Closed at BOTTOM
    const priorityLeads = useMemo(
        () => filteredLeads.filter((l) => l.priorityTier === 'priority_scheduled'),
        [filteredLeads]
    )
    const followupLeads = useMemo(
        () => filteredLeads.filter((l) => l.priorityTier === 'followup_active'),
        [filteredLeads]
    )
    const closedLeads = useMemo(
        () => filteredLeads.filter((l) => l.priorityTier === 'closed'),
        [filteredLeads]
    )

    const filteredCallRecords = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        return allCallRecords.filter((rec) => {
            if (recordScope === 'day' && !rec.isOnSelectedDay) return false
            if (recordOutcomeFilter === 'connected' && !rec.connected) return false
            if (recordOutcomeFilter === 'missed' && rec.connected) return false
            if (recordOutcomeFilter === 'recording' && !(rec.hasRecording && rec.recordingUrl)) return false
            if (q) {
                const match =
                    String(rec.leadName || '').toLowerCase().includes(q) ||
                    String(rec.company || '').toLowerCase().includes(q) ||
                    String(rec.phone || '').toLowerCase().includes(q) ||
                    String(rec.agentName || '').toLowerCase().includes(q) ||
                    String(rec.note || '').toLowerCase().includes(q) ||
                    String(rec.outcome || '').toLowerCase().includes(q)
                if (!match) return false
            }
            return true
        })
    }, [allCallRecords, recordScope, recordOutcomeFilter, searchQuery])

    const handleStepDay = (delta: number) => {
        try {
            const cur = parseISO(selectedDate)
            const next = delta > 0 ? addDays(cur, delta) : subDays(cur, Math.abs(delta))
            setSelectedDate(format(next, 'yyyy-MM-dd'))
        } catch {
            // ignore
        }
    }

    const handleExportCsv = () => {
        if (!filteredLeads.length) return
        const headers = [
            'Priority Section',
            'Lead Name',
            'Company',
            'Phone',
            'Stage',
            'Assigned Telecaller',
            `Calls On ${selectedDate}`,
            'Day Call Times',
            'Total Calls Overall',
            'Picked / Connected Calls',
            'Missed / Unanswered Calls',
            'Incoming Missed',
            'Follow-ups Done',
            'First Call Delay',
            'Last Call Gap',
            'Time Since Last Call',
            'Recordings Count',
            'Follow-up Status',
            'Exact Reason / Next Schedule'
        ]
        const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
        const rows = filteredLeads.map((l) => [
            esc(l.priorityTier),
            esc(l.name),
            esc(l.company),
            esc(l.phone),
            esc(l.stage),
            esc(l.assignedToName),
            l.callsOnDay,
            esc((l.dayCalls || []).map((c: any) => `${format(new Date(c.timestamp), 'h:mm a')} (${c.outcome})`).join(' | ')),
            l.totalCalls,
            l.connectedCalls,
            l.unansweredCalls,
            l.missedIncomingOverall || 0,
            l.followupsDoneCount,
            esc(l.firstCallDelayLabel || '-'),
            esc(l.lastCallGapLabel || '-'),
            esc(l.totalCalls === 0 ? `Never (${l.idleLabel})` : `${l.idleLabel} ago`),
            l.recordingsCount || 0,
            esc(l.followupStatusLabel),
            esc(l.noFollowUpReason)
        ])
        const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `lead_call_tracking_${selectedDate}.csv`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
    }

    const getDayCallsBadge = (lead: any) => {
        if (lead.callsOnDay >= 4) {
            return (
                <Badge className="bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30 text-[10px] font-extrabold">
                    <Flame className="h-3 w-3 mr-1" /> {lead.callsOnDay}x Calls on Day
                </Badge>
            )
        }
        if (lead.callsOnDay === 3) {
            return (
                <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px] font-extrabold">
                    3x Calls on Day
                </Badge>
            )
        }
        if (lead.callsOnDay > 0) {
            return (
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] font-bold">
                    {lead.callsOnDay} Call{lead.callsOnDay > 1 ? 's' : ''} on Day
                </Badge>
            )
        }
        return (
            <Badge variant="outline" className="text-[10px] font-semibold text-muted-foreground border-border/60">
                0 Calls on Day
            </Badge>
        )
    }

    const getStatusBadge = (lead: any) => {
        switch (lead.followupStatus) {
            case 'never_called':
                return (
                    <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[10px] font-bold">
                        <PhoneOff className="h-3 w-3 mr-1" /> Never Called
                    </Badge>
                )
            case 'overdue_followup':
                return (
                    <Badge className="bg-red-600 text-white text-[10px] font-bold">
                        <AlertTriangle className="h-3 w-3 mr-1" /> Overdue ({lead.overdueLabel})
                    </Badge>
                )
            case 'no_pickup':
                return (
                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px] font-bold">
                        <PhoneMissed className="h-3 w-3 mr-1" /> Not Picking Up
                    </Badge>
                )
            case 'followup_not_scheduled':
                return (
                    <Badge className="bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30 text-[10px] font-bold">
                        <Clock className="h-3 w-3 mr-1" /> No Next Follow-up
                    </Badge>
                )
            case 'closed_won':
                return (
                    <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                        ✓ Deal Won
                    </Badge>
                )
            case 'closed_lost':
                return (
                    <Badge variant="outline" className="text-[10px] font-bold text-slate-500">
                        Closed / Lost
                    </Badge>
                )
            default:
                return (
                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] font-bold">
                        <CheckCircle2 className="h-3 w-3 mr-1" /> {lead.isScheduledOnDay ? 'Scheduled Today' : 'Follow-up Scheduled'}
                    </Badge>
                )
        }
    }

    const formattedDayLabel = useMemo(() => {
        try {
            return format(parseISO(selectedDate), 'dd MMM yyyy (EEE)')
        } catch {
            return selectedDate
        }
    }, [selectedDate])

    const calls3ExactCount = useMemo(
        () => allLeadRows.filter((r) => r.callsOnDay === 3).length,
        [allLeadRows]
    )

    const bucketPills: Array<{ key: QuickBucket; label: string; count: number; tone?: string }> = [
        { key: 'all', label: 'All Leads', count: summary.totalLeads ?? allLeadRows.length },
        { key: 'priority_scheduled', label: 'Priority & Scheduled (Top)', count: summary.priorityScheduledCount ?? 0, tone: 'text-red-600' },
        { key: 'followup_leads', label: 'Follow-up Leads', count: allLeadRows.filter((r) => !r.isClosed && (r.followupCallsOverall > 0 || r.followupsDoneCount > 1)).length, tone: 'text-indigo-600' },
        { key: 'calls_0_today', label: '0 Calls on Day (Pending)', count: summary.leadsNotCalledOnDay ?? 0, tone: 'text-rose-600' },
        { key: 'only_1_call', label: 'Only 1 Call Overall (1x)', count: summary.onlyOneCallLeads ?? 0, tone: 'text-sky-600' },
        { key: 'calls_3_today', label: '3 Calls on Day (3x)', count: calls3ExactCount, tone: 'text-amber-600' },
        { key: 'calls_4_plus_today', label: '4+ Calls on Day (4x+)', count: summary.leadsCalled4PlusOnDay ?? 0, tone: 'text-purple-600' },
        { key: 'never_called', label: 'Never Called (0 Calls Ever)', count: summary.neverCalledLeads ?? 0, tone: 'text-red-600' },
        { key: 'not_picking_up', label: 'Missed / Not Picking Up', count: summary.notPickingUpLeads ?? 0, tone: 'text-amber-700' },
        { key: 'overdue_followup', label: 'Overdue Follow-ups', count: summary.overdueFollowups ?? 0, tone: 'text-rose-600' },
        { key: 'no_followup_set', label: 'No Next Follow-up Set', count: summary.followupNotScheduledLeads ?? 0, tone: 'text-orange-600' },
        { key: 'has_recording', label: 'With Recording 🎙️', count: summary.leadsWithRecordingCount ?? 0, tone: 'text-emerald-600' }
    ]

    const renderLeadTable = (rows: any[], emptyMsg: string) => (
        <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
                <thead>
                    <tr className="border-b border-border/40 text-[10px] uppercase font-bold text-muted-foreground">
                        <th className="py-2.5 px-3">Lead &amp; Phone</th>
                        <th className="py-2.5 px-2">Telecaller</th>
                        <th className="py-2.5 px-2">Calls on {format(parseISO(selectedDate), 'dd MMM')} &amp; Exact Timings</th>
                        <th className="py-2.5 px-2">Overall Picked / Missed &amp; Follow-ups</th>
                        <th className="py-2.5 px-2">Time / Days Gap</th>
                        <th className="py-2.5 px-3">Follow-up Status &amp; Exact Reason</th>
                        <th className="py-2.5 px-2 text-right">Recording &amp; History</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                    {rows.length === 0 && (
                        <tr>
                            <td colSpan={7} className="py-8 text-center text-muted-foreground">
                                {emptyMsg}
                            </td>
                        </tr>
                    )}

                    {rows.map((lead) => {
                        const isInlinePlaying = playingInlineId === lead.id
                        return (
                            <Fragment key={lead.id}>
                                <tr className="hover:bg-muted/25 transition-colors align-top">
                                    <td className="py-3 px-3 min-w-[180px]">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-extrabold text-foreground">{lead.name}</span>
                                            {lead.isScheduledOnDay && (
                                                <Badge className="bg-indigo-600 text-white text-[9px] py-0 px-1.5">
                                                    Scheduled Today
                                                </Badge>
                                            )}
                                        </div>
                                        {lead.company && (
                                            <div className="text-[11px] text-muted-foreground font-medium">{lead.company}</div>
                                        )}
                                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                            {lead.phone && (
                                                <a href={`tel:${lead.phone}`} className="text-[11px] font-semibold text-primary hover:underline">
                                                    {lead.phone}
                                                </a>
                                            )}
                                            <Badge variant="outline" className="text-[9px] font-bold uppercase">
                                                {lead.stage}
                                            </Badge>
                                            {lead.totalCalls === 1 && !lead.isClosed && (
                                                <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30 text-[9px] font-bold">
                                                    1 Call Only
                                                </Badge>
                                            )}
                                        </div>
                                    </td>

                                    <td className="py-3 px-2 whitespace-nowrap">
                                        <span className="font-bold text-foreground block">{lead.assignedToName}</span>
                                        <span className="text-[10px] text-muted-foreground">{lead.source}</span>
                                        {lead.value > 0 && (
                                            <span className="text-[10px] font-bold text-emerald-600 block">
                                                {formatCurrency(lead.value)}
                                            </span>
                                        )}
                                    </td>

                                    <td className="py-3 px-2 min-w-[190px]">
                                        <div className="flex items-center gap-1 flex-wrap">
                                            {getDayCallsBadge(lead)}
                                            {lead.followupCallsOnDay > 0 && (
                                                <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-500/10 px-1.5 py-0.5 rounded">
                                                    {lead.followupCallsOnDay} follow-up
                                                </span>
                                            )}
                                        </div>
                                        {lead.callsOnDay > 0 && (
                                            <div className="text-[10px] text-muted-foreground mt-1">
                                                <span className="text-emerald-600 font-bold">{lead.connectedOnDay} picked</span>
                                                {' · '}
                                                <span className="text-rose-600 font-bold">{lead.unansweredOnDay} missed</span>
                                            </div>
                                        )}
                                        {/* Exact call times on that day */}
                                        {Array.isArray(lead.dayCalls) && lead.dayCalls.length > 0 && (
                                            <div className="mt-1.5 space-y-1">
                                                {lead.dayCalls.slice(0, 4).map((dc: any, idx: number) => (
                                                    <div key={dc.id || idx} className="text-[10px] flex items-center gap-1 flex-wrap bg-muted/40 rounded-md px-1.5 py-0.5">
                                                        <span className="font-bold text-foreground">
                                                            {format(new Date(dc.timestamp), 'h:mm a')}
                                                        </span>
                                                        <span className={dc.connected ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                                                            {dc.connected ? '✓' : '✗'} {dc.outcome}
                                                        </span>
                                                        {dc.durationSeconds > 0 && (
                                                            <span className="text-muted-foreground">({dc.durationFormatted})</span>
                                                        )}
                                                    </div>
                                                ))}
                                                {lead.dayCalls.length > 4 && (
                                                    <span className="text-[10px] text-primary font-semibold">
                                                        +{lead.dayCalls.length - 4} more calls
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </td>

                                    <td className="py-3 px-2 whitespace-nowrap min-w-[155px]">
                                        <div className="font-extrabold text-foreground">
                                            Total: {lead.totalCalls} Call{lead.totalCalls === 1 ? '' : 's'}
                                        </div>
                                        <div className="text-[10px] mt-0.5">
                                            <span className="text-emerald-600 font-bold">{lead.connectedCalls} Picked</span>
                                            {' · '}
                                            <span className="text-rose-600 font-bold">{lead.unansweredCalls} Missed</span>
                                        </div>
                                        {lead.missedIncomingOverall > 0 && (
                                            <div className="text-[10px] text-red-600 font-semibold">
                                                Incoming Missed: {lead.missedIncomingOverall}
                                            </div>
                                        )}
                                        <div className="text-[10px] text-indigo-600 font-semibold mt-0.5">
                                            Follow-up Calls: {lead.followupCallsOverall ?? 0} · {lead.totalTalkTimeFormatted}
                                        </div>
                                    </td>

                                    <td className="py-3 px-2 min-w-[150px]">
                                        {lead.lastCallAt ? (
                                            <>
                                                <div className="font-bold text-foreground">{lead.idleLabel} ago</div>
                                                <div className="text-[10px] text-muted-foreground">
                                                    {format(new Date(lead.lastCallAt), 'dd MMM, h:mm a')}
                                                </div>
                                                {lead.firstCallDelayLabel && (
                                                    <div className="text-[10px] text-sky-700 dark:text-sky-300 mt-0.5">
                                                        First call: after {lead.firstCallDelayLabel}
                                                    </div>
                                                )}
                                                {lead.lastCallGapLabel && (
                                                    <div className="text-[10px] text-muted-foreground">
                                                        Last gap: {lead.lastCallGapLabel}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                <div className="font-bold text-rose-600">Never Called</div>
                                                <div className="text-[10px] text-muted-foreground">
                                                    Waiting: {lead.idleLabel}
                                                </div>
                                            </>
                                        )}
                                    </td>

                                    <td className="py-3 px-3 min-w-[230px] max-w-[300px] space-y-1">
                                        <div>{getStatusBadge(lead)}</div>
                                        <p className="text-[11px] text-foreground/85 leading-snug">
                                            {lead.noFollowUpReason}
                                        </p>
                                        {lead.lastNote && (
                                            <p className="text-[10px] text-muted-foreground italic line-clamp-2" title={lead.lastNote}>
                                                Note: "{lead.lastNote}"
                                            </p>
                                        )}
                                    </td>

                                    <td className="py-3 px-2 text-right whitespace-nowrap">
                                        <div className="flex flex-col items-end gap-1">
                                            {lead.latestRecordingUrl && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant={isInlinePlaying ? 'default' : 'secondary'}
                                                    onClick={() => setPlayingInlineId(isInlinePlaying ? null : lead.id)}
                                                    className="h-7 px-2.5 rounded-lg text-[10px] font-bold"
                                                >
                                                    <Mic className="h-3 w-3 mr-1" />
                                                    {isInlinePlaying ? 'Hide Audio' : `Play (${lead.recordingsCount})`}
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                    setPlayingModalRecId(null)
                                                    setInspectLead(lead)
                                                }}
                                                className="h-7 px-2.5 rounded-lg text-[10px] font-bold"
                                            >
                                                <History className="h-3 w-3 mr-1" /> History ({lead.history?.length || 0})
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => navigate('/leads')}
                                                className="h-6 px-2 text-[10px] font-semibold text-muted-foreground hover:text-primary"
                                            >
                                                Open Lead <ArrowUpRight className="h-3 w-3 ml-0.5" />
                                            </Button>
                                        </div>
                                    </td>
                                </tr>
                                {isInlinePlaying && lead.latestRecordingUrl && (
                                    <tr className="bg-primary/5">
                                        <td colSpan={7} className="px-4 py-2.5">
                                            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                                                <span className="text-[11px] font-bold text-primary flex items-center gap-1.5 shrink-0">
                                                    <Mic className="h-3.5 w-3.5" /> Latest Call Recording — {lead.name}:
                                                </span>
                                                <audio controls preload="metadata" className="w-full h-9" src={lead.latestRecordingUrl}>
                                                    <a href={lead.latestRecordingUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">
                                                        Open recording
                                                    </a>
                                                </audio>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </Fragment>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )

    return (
        <div className="space-y-5">
            {/* Top Controls & Date Switcher */}
            <Card className="p-4 sm:p-5 rounded-3xl border border-border/50 bg-card shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                            <div className="h-9 w-9 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 flex items-center justify-center">
                                <PhoneCall className="h-4 w-4" />
                            </div>
                            <div>
                                <h3 className="text-base sm:text-lg font-extrabold text-foreground flex items-center gap-2 flex-wrap">
                                    Leads Call, Recordings &amp; Follow-up Tracker
                                    <Badge className="bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 text-[10px]">
                                        {formattedDayLabel}
                                    </Badge>
                                    {(summary.recordedCallsCount ?? 0) > 0 && (
                                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px]">
                                            <Mic className="h-3 w-3 mr-1" /> {summary.recordedCallsCount} Recordings Synced
                                        </Badge>
                                    )}
                                </h3>
                                <p className="text-xs text-muted-foreground">
                                    Priority &amp; Scheduled calls top mein, Follow-ups niche · Call Metrics recordings, picked vs missed calls, aur exact call timings.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Day Navigation */}
                        <div className="flex items-center gap-1 bg-muted/40 p-1 rounded-xl border border-border/50">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 rounded-lg"
                                onClick={() => handleStepDay(-1)}
                                title="Previous Day"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <Input
                                type="date"
                                value={selectedDate}
                                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                                className="h-7 w-[135px] text-xs font-bold border-0 bg-background rounded-lg px-2"
                            />
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 rounded-lg"
                                onClick={() => handleStepDay(1)}
                                title="Next Day"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="h-7 px-2.5 text-[11px] font-bold rounded-lg"
                                onClick={() => setSelectedDate(new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10))}
                            >
                                Today
                            </Button>
                        </div>

                        {!isPersonalView && agents.length > 0 && (
                            <Select value={agentFilter} onValueChange={setAgentFilter}>
                                <SelectTrigger className="h-9 w-[170px] rounded-xl text-xs font-semibold">
                                    <SelectValue placeholder="All Telecallers" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all" className="text-xs font-semibold">All Telecallers</SelectItem>
                                    {agents.map((ag: any) => (
                                        <SelectItem key={ag.userId || ag.name} value={ag.userId || ag.name} className="text-xs font-semibold">
                                            {ag.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}

                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleExportCsv}
                            disabled={!filteredLeads.length}
                            className="h-9 rounded-xl text-xs font-bold"
                        >
                            <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
                        </Button>

                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={fetchTracking}
                            className="h-9 w-9 rounded-xl"
                            title="Refresh Tracking Data"
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>
                    </div>
                </div>

                {/* 8 Clear Tracking KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                    <div className="p-3 rounded-2xl bg-red-500/5 border border-red-500/25 cursor-pointer hover:bg-red-500/10 transition-colors" onClick={() => setBucket('priority_scheduled')}>
                        <span className="text-[10px] font-bold uppercase text-red-700 dark:text-red-300 block">Priority / Due</span>
                        <span className="text-xl font-extrabold text-red-600">{summary.priorityScheduledCount ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">Sched Today: {summary.scheduledTodayCount ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-indigo-500/5 border border-indigo-500/20">
                        <span className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300 block">Calls on Day</span>
                        <span className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">{summary.totalCallsOnDay ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">New: {summary.newCallsOnDay ?? 0} · FU: {summary.followupCallsOnDay ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20">
                        <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 block">Picked vs Missed</span>
                        <span className="text-xl font-extrabold text-emerald-600">{summary.connectedCallsOnDay ?? 0}</span>
                        <span className="text-sm font-extrabold text-rose-600"> / {summary.missedCallsOnDay ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">All: {summary.connectedCallsOverall ?? 0}✓ · {summary.missedCallsOverall ?? 0}✗</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-amber-500/5 border border-amber-500/25 cursor-pointer hover:bg-amber-500/10 transition-colors" onClick={() => setBucket('calls_3_today')}>
                        <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300 block">3x+ Called Today</span>
                        <span className="text-xl font-extrabold text-amber-600">{summary.leadsCalled3PlusOnDay ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">4x+ Calls: {summary.leadsCalled4PlusOnDay ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-sky-500/5 border border-sky-500/20 cursor-pointer hover:bg-sky-500/10 transition-colors" onClick={() => setBucket('only_1_call')}>
                        <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300 block">Only 1 Call (1x)</span>
                        <span className="text-xl font-extrabold text-sky-600">{summary.onlyOneCallLeads ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">Never Called: {summary.neverCalledLeads ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-amber-500/5 border border-amber-500/25 cursor-pointer hover:bg-amber-500/10 transition-colors" onClick={() => setBucket('not_picking_up')}>
                        <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300 block">Not Picking Up</span>
                        <span className="text-xl font-extrabold text-amber-600">{summary.notPickingUpLeads ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">In-Missed: {summary.missedIncomingOverall ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-muted/30 border border-border/50 cursor-pointer hover:bg-muted/50 transition-colors" onClick={() => setBucket('followup_leads')}>
                        <span className="text-[10px] font-bold uppercase text-muted-foreground block">Follow-up Calls</span>
                        <span className="text-xl font-extrabold text-foreground">{summary.followupCallsOverall ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">Overdue: {summary.overdueFollowups ?? 0} · Unset: {summary.followupNotScheduledLeads ?? 0}</span>
                    </div>

                    <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/25 cursor-pointer hover:bg-emerald-500/10 transition-colors" onClick={() => setBucket('has_recording')}>
                        <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 block">Recordings 🎙️</span>
                        <span className="text-xl font-extrabold text-emerald-600">{summary.recordedCallsCount ?? 0}</span>
                        <span className="text-[10px] text-muted-foreground block">Leads: {summary.leadsWithRecordingCount ?? 0}</span>
                    </div>
                </div>
            </Card>

            {/* Telecaller Accountability Breakdown (Admin coaching view) */}
            {!isPersonalView && telecallers.length > 0 && (
                <Card className="p-4 sm:p-5 rounded-3xl border border-border/50 bg-card shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-primary" />
                            <h4 className="font-bold text-sm text-foreground">
                                Telecaller Coaching &amp; Accountability Summary ({formattedDayLabel})
                            </h4>
                        </div>
                        {agentFilter !== 'all' && (
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setAgentFilter('all')}
                                className="h-7 text-xs font-bold text-primary"
                            >
                                Show All Telecallers
                            </Button>
                        )}
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b border-border/40 text-[10px] uppercase font-bold text-muted-foreground">
                                    <th className="py-2 px-3">Telecaller</th>
                                    <th className="py-2 px-2 text-center">Active Leads</th>
                                    <th className="py-2 px-2 text-center">Calls on Day (Picked/Missed)</th>
                                    <th className="py-2 px-2 text-center">Overall (Picked/Missed)</th>
                                    <th className="py-2 px-2 text-center">3x+ Called</th>
                                    <th className="py-2 px-2 text-center">Only 1x</th>
                                    <th className="py-2 px-2 text-center">Never Called</th>
                                    <th className="py-2 px-2 text-center">Overdue / Gaps</th>
                                    <th className="py-2 px-2 text-center">Recordings</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/20">
                                {telecallers.map((tc: any) => {
                                    const rowKey = tc.agentId || tc.agentName
                                    const isSelected = agentFilter === rowKey || agentFilter === tc.agentName
                                    return (
                                        <tr
                                            key={rowKey}
                                            onClick={() => setAgentFilter(isSelected ? 'all' : rowKey)}
                                            className={`cursor-pointer transition-colors ${isSelected ? 'bg-primary/10' : 'hover:bg-muted/30'}`}
                                        >
                                            <td className="py-2.5 px-3 font-bold text-foreground">{tc.agentName}</td>
                                            <td className="py-2.5 px-2 text-center font-semibold">{tc.activeLeads} <span className="text-[10px] text-muted-foreground">/ {tc.totalLeads}</span></td>
                                            <td className="py-2.5 px-2 text-center">
                                                <span className="font-bold text-indigo-600">{tc.callsOnDay}</span>{' '}
                                                <span className="text-[10px] text-muted-foreground">({tc.connectedOnDay || 0}✓ / {tc.missedOnDay || 0}✗)</span>
                                            </td>
                                            <td className="py-2.5 px-2 text-center">
                                                <span className="font-bold">{tc.callsOverall}</span>{' '}
                                                <span className="text-[10px] text-muted-foreground">({tc.connectedOverall || 0}✓ / {tc.missedOverall || 0}✗)</span>
                                            </td>
                                            <td className="py-2.5 px-2 text-center">
                                                {tc.leadsCalled3PlusOnDay > 0 ? (
                                                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px] font-bold">
                                                        {tc.leadsCalled3PlusOnDay}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-muted-foreground">0</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-2 text-center font-semibold text-sky-600">{tc.onlyOneCallLeads || 0}</td>
                                            <td className="py-2.5 px-2 text-center">
                                                {tc.neverCalledLeads > 0 ? (
                                                    <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[10px] font-bold">
                                                        {tc.neverCalledLeads}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-emerald-600 font-bold">0</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-2 text-center">
                                                <span className="text-red-600 font-bold">{tc.overdueFollowups}</span>
                                                <span className="text-muted-foreground"> / </span>
                                                <span className="text-orange-600 font-semibold">{tc.followupNotScheduledLeads}</span>
                                            </td>
                                            <td className="py-2.5 px-2 text-center">
                                                <Badge variant="outline" className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                                    🎙️ {tc.recordingsCount || 0}
                                                </Badge>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Main Switcher: Priority & Follow-up Leads vs Every Individual Call & Recording Log */}
            <Card className="p-4 sm:p-5 rounded-3xl border border-border/50 bg-card shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border/30">
                    <div className="inline-flex rounded-xl bg-muted/50 p-1 border border-border/50 gap-1">
                        <button
                            type="button"
                            onClick={() => setViewMode('priority_leads')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                viewMode === 'priority_leads'
                                    ? 'bg-background text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            <ListFilter className="h-3.5 w-3.5 text-primary" />
                            <span>Priority &amp; Lead-by-Lead ({filteredLeads.length})</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('call_records')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                viewMode === 'call_records'
                                    ? 'bg-background text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            <Mic className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Every Call Record &amp; Audio ({filteredCallRecords.length})</span>
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full sm:w-72">
                            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search lead, phone, note, telecaller..."
                                className="h-9 pl-9 rounded-xl text-xs"
                            />
                        </div>

                        {viewMode === 'priority_leads' ? (
                            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortMode)}>
                                <SelectTrigger className="h-9 w-[205px] rounded-xl text-xs font-semibold">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="problem_first" className="text-xs font-semibold">Priority &amp; Scheduled First</SelectItem>
                                    <SelectItem value="most_calls_today" className="text-xs font-semibold">Most Calls on Day First</SelectItem>
                                    <SelectItem value="most_calls_overall" className="text-xs font-semibold">Most Overall Calls First</SelectItem>
                                    <SelectItem value="longest_idle" className="text-xs font-semibold">Longest Time Without Call</SelectItem>
                                </SelectContent>
                            </Select>
                        ) : (
                            <div className="flex items-center gap-1.5">
                                <Select value={recordScope} onValueChange={(v) => setRecordScope(v as 'day' | 'all')}>
                                    <SelectTrigger className="h-9 w-[140px] rounded-xl text-xs font-semibold">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all" className="text-xs font-semibold">All Recent Calls</SelectItem>
                                        <SelectItem value="day" className="text-xs font-semibold">Calls on {format(parseISO(selectedDate), 'dd MMM')}</SelectItem>
                                    </SelectContent>
                                </Select>
                                <Select value={recordOutcomeFilter} onValueChange={(v) => setRecordOutcomeFilter(v as any)}>
                                    <SelectTrigger className="h-9 w-[150px] rounded-xl text-xs font-semibold">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all" className="text-xs font-semibold">All Call Outcomes</SelectItem>
                                        <SelectItem value="connected" className="text-xs font-semibold">Picked / Connected ✓</SelectItem>
                                        <SelectItem value="missed" className="text-xs font-semibold">Missed / No Answer ✗</SelectItem>
                                        <SelectItem value="recording" className="text-xs font-semibold">Has Audio Recording 🎙️</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                </div>

                {viewMode === 'priority_leads' ? (
                    <>
                        {/* Quick Filter Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-border/30">
                            <span className="text-[11px] font-bold uppercase text-muted-foreground mr-1 flex items-center gap-1">
                                <Filter className="h-3.5 w-3.5" /> Filter:
                            </span>
                            {bucketPills.map((p) => {
                                const active = bucket === p.key
                                return (
                                    <button
                                        key={p.key}
                                        type="button"
                                        onClick={() => setBucket(p.key)}
                                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 ${
                                            active
                                                ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                                                : 'bg-muted/30 border-border/50 text-foreground hover:bg-muted/60'
                                        }`}
                                    >
                                        <span>{p.label}</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${active ? 'bg-white/20 text-white' : `bg-background ${p.tone || 'text-foreground'}`}`}>
                                            {p.count}
                                        </span>
                                    </button>
                                )
                            })}
                        </div>

                        {loading && filteredLeads.length === 0 ? (
                            <div className="py-12 text-center text-xs text-muted-foreground">
                                Loading lead call &amp; follow-up tracking...
                            </div>
                        ) : (
                            <div className="space-y-6">
                                {/* TOP SECTION: Urgent Priority & Scheduled Calls */}
                                {priorityLeads.length > 0 && (
                                    <div className="space-y-2 rounded-2xl border border-rose-500/30 bg-rose-500/[0.03] p-3">
                                        <div className="flex items-center justify-between gap-2 px-1">
                                            <h4 className="text-xs sm:text-sm font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                                                <AlertTriangle className="h-4 w-4" />
                                                TOP PRIORITY &amp; SCHEDULED CALLS ({priorityLeads.length})
                                                <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
                                                    — Overdue calls, Aaj scheduled calls, aur Uncalled urgent leads
                                                </span>
                                            </h4>
                                        </div>
                                        {renderLeadTable(priorityLeads, 'No urgent priority leads match this filter.')}
                                    </div>
                                )}

                                {/* MIDDLE SECTION: Active Follow-up Calls & Remaining Leads */}
                                {(followupLeads.length > 0 || priorityLeads.length === 0) && (
                                    <div className="space-y-2 rounded-2xl border border-border/50 bg-background p-3">
                                        <div className="flex items-center justify-between gap-2 px-1">
                                            <h4 className="text-xs sm:text-sm font-extrabold text-foreground flex items-center gap-2">
                                                <PhoneCall className="h-4 w-4 text-indigo-600" />
                                                FOLLOW-UP CALLS &amp; ACTIVE LEADS ({followupLeads.length})
                                                <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
                                                    — Ongoing follow-ups, repeated calls, aur not-picking-up leads
                                                </span>
                                            </h4>
                                        </div>
                                        {renderLeadTable(
                                            followupLeads,
                                            priorityLeads.length > 0
                                                ? 'Baaki koi active follow-up lead is filter me match nahi hui.'
                                                : 'Is filter ke liye koi lead match nahi hui.'
                                        )}
                                    </div>
                                )}

                                {/* BOTTOM SECTION: Closed / Completed Leads (Collapsible) */}
                                {closedLeads.length > 0 && (
                                    <div className="rounded-2xl border border-border/40 bg-muted/20 p-3 space-y-2">
                                        <button
                                            type="button"
                                            onClick={() => setShowClosedSection((v) => !v)}
                                            className="w-full flex items-center justify-between text-xs font-bold text-muted-foreground hover:text-foreground px-1"
                                        >
                                            <span>Closed / Won / Lost Leads ({closedLeads.length})</span>
                                            {showClosedSection ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                        </button>
                                        {showClosedSection && renderLeadTable(closedLeads, 'No closed leads.')}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                ) : (
                    /* INDIVIDUAL CALL RECORDS & RECORDINGS FEED (CallMetrics + Manual) */
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b border-border/40 text-[10px] uppercase font-bold text-muted-foreground">
                                    <th className="py-2.5 px-3">Date &amp; Exact Time</th>
                                    <th className="py-2.5 px-2">Lead &amp; Phone</th>
                                    <th className="py-2.5 px-2">Telecaller</th>
                                    <th className="py-2.5 px-2">Direction &amp; Type</th>
                                    <th className="py-2.5 px-2">Picked / Missed Outcome</th>
                                    <th className="py-2.5 px-2">Talk Time &amp; Gap</th>
                                    <th className="py-2.5 px-3">Conversation Notes</th>
                                    <th className="py-2.5 px-2 text-right">Audio Recording</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/20">
                                {filteredCallRecords.length === 0 && (
                                    <tr>
                                        <td colSpan={8} className="py-10 text-center text-muted-foreground">
                                            Selected filter ke liye koi call record nahi mila.
                                        </td>
                                    </tr>
                                )}
                                {filteredCallRecords.map((rec) => {
                                    const isPlaying = playingInlineId === rec.id
                                    return (
                                        <Fragment key={rec.id}>
                                            <tr className="hover:bg-muted/25 transition-colors align-top">
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-foreground">
                                                        {format(new Date(rec.timestamp), 'h:mm:ss a')}
                                                    </div>
                                                    <div className="text-[10px] text-muted-foreground">
                                                        {format(new Date(rec.timestamp), 'dd MMM yyyy')}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-2 min-w-[150px]">
                                                    <div className="font-bold text-foreground">{rec.leadName}</div>
                                                    {rec.company && <div className="text-[10px] text-muted-foreground">{rec.company}</div>}
                                                    {rec.phone && <div className="text-[10px] text-primary">{rec.phone}</div>}
                                                </td>
                                                <td className="py-2.5 px-2 whitespace-nowrap font-semibold">
                                                    {rec.agentName}
                                                </td>
                                                <td className="py-2.5 px-2 whitespace-nowrap space-y-1">
                                                    <div className="flex items-center gap-1">
                                                        {rec.direction === 'inbound' ? (
                                                            <Badge variant="outline" className="text-[9px] font-bold">
                                                                <PhoneIncoming className="h-2.5 w-2.5 mr-1 text-blue-600" /> Incoming
                                                            </Badge>
                                                        ) : (
                                                            <Badge variant="outline" className="text-[9px] font-bold">
                                                                <PhoneOutgoing className="h-2.5 w-2.5 mr-1 text-indigo-600" /> Outgoing
                                                            </Badge>
                                                        )}
                                                        {rec.source === 'callmetrics' && (
                                                            <Badge variant="secondary" className="text-[9px]">Call Metrics</Badge>
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-muted-foreground font-semibold">
                                                        {rec.callStage === 'new_call' ? '🆕 First Call' : '🔁 Follow-up Call'}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-2 whitespace-nowrap">
                                                    {rec.connected ? (
                                                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px] font-bold">
                                                            ✓ {rec.outcome}
                                                        </Badge>
                                                    ) : (
                                                        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[10px] font-bold">
                                                            ✗ {rec.isMissedIncoming ? 'Missed Incoming' : rec.outcome}
                                                        </Badge>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-2 whitespace-nowrap">
                                                    <div className="font-bold text-foreground">{rec.durationFormatted || '0s'}</div>
                                                    {rec.gapSincePrevLabel && (
                                                        <div className="text-[10px] text-muted-foreground">
                                                            after {rec.gapSincePrevLabel}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 min-w-[200px] max-w-[280px]">
                                                    <p className="text-[11px] text-foreground/85 line-clamp-2">
                                                        {rec.note || rec.disposition || <span className="text-muted-foreground italic">No notes</span>}
                                                    </p>
                                                </td>
                                                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                                    {rec.hasRecording && rec.recordingUrl ? (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant={isPlaying ? 'default' : 'outline'}
                                                            onClick={() => setPlayingInlineId(isPlaying ? null : rec.id)}
                                                            className="h-7 px-2.5 text-[10px] font-bold rounded-lg"
                                                        >
                                                            <Mic className="h-3 w-3 mr-1" /> {isPlaying ? 'Hide' : 'Play'}
                                                        </Button>
                                                    ) : (
                                                        <span className="text-[10px] text-muted-foreground">No audio</span>
                                                    )}
                                                </td>
                                            </tr>
                                            {isPlaying && rec.recordingUrl && (
                                                <tr className="bg-primary/5">
                                                    <td colSpan={8} className="px-4 py-2">
                                                        <audio controls preload="metadata" className="w-full h-9" src={rec.recordingUrl}>
                                                            <a href={rec.recordingUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">
                                                                Open recording
                                                            </a>
                                                        </audio>
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Full Call & Follow-up Timeline Drilldown Dialog with Audio Player */}
            <Dialog open={Boolean(inspectLead)} onOpenChange={(o) => !o && setInspectLead(null)}>
                <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl p-6">
                    {inspectLead && (
                        <>
                            <DialogHeader>
                                <DialogTitle className="text-lg font-extrabold flex items-center gap-2 flex-wrap">
                                    <span>{inspectLead.name}</span>
                                    {inspectLead.company && (
                                        <Badge variant="outline" className="text-xs font-semibold">{inspectLead.company}</Badge>
                                    )}
                                    {getStatusBadge(inspectLead)}
                                </DialogTitle>
                                <DialogDescription className="text-xs space-y-1 pt-1">
                                    <div>
                                        Phone: <strong>{inspectLead.phone || 'N/A'}</strong> · Assigned To: <strong>{inspectLead.assignedToName}</strong> · Stage: <strong className="uppercase">{inspectLead.stage}</strong>
                                    </div>
                                    <div className="text-foreground/90 font-medium">
                                        {inspectLead.noFollowUpReason}
                                    </div>
                                </DialogDescription>
                            </DialogHeader>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 py-2">
                                <div className="p-2.5 rounded-xl bg-muted/40 border text-center">
                                    <span className="text-[10px] font-bold uppercase text-muted-foreground block">Calls on Day</span>
                                    <span className="text-lg font-extrabold">{inspectLead.callsOnDay}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-muted/40 border text-center">
                                    <span className="text-[10px] font-bold uppercase text-muted-foreground block">Total Calls</span>
                                    <span className="text-lg font-extrabold">{inspectLead.totalCalls}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-muted/40 border text-center">
                                    <span className="text-[10px] font-bold uppercase text-muted-foreground block">Picked / Missed</span>
                                    <span className="text-sm font-extrabold text-emerald-600">{inspectLead.connectedCalls}</span>
                                    {' / '}
                                    <span className="text-sm font-extrabold text-rose-600">{inspectLead.unansweredCalls}</span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-muted/40 border text-center">
                                    <span className="text-[10px] font-bold uppercase text-muted-foreground block">First Call / Talk Time</span>
                                    <span className="text-xs font-extrabold text-primary block">{inspectLead.totalTalkTimeFormatted}</span>
                                    {inspectLead.firstCallDelayLabel && (
                                        <span className="text-[10px] text-muted-foreground">Delay: {inspectLead.firstCallDelayLabel}</span>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2.5 pt-2">
                                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                    <Sparkles className="h-3.5 w-3.5 text-primary" /> Complete Call, Recording &amp; Follow-up Timeline ({inspectLead.history?.length || 0})
                                </h4>

                                {(!inspectLead.history || inspectLead.history.length === 0) ? (
                                    <div className="p-6 rounded-2xl border border-dashed text-center text-xs text-muted-foreground">
                                        Abhi tak is lead par ek bhi call ya follow-up log nahi hua hai.
                                    </div>
                                ) : (
                                    <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
                                        {inspectLead.history.map((item: any) => {
                                            const isModalPlaying = playingModalRecId === item.id
                                            return (
                                                <div key={item.id} className="p-3 rounded-2xl border border-border/50 bg-muted/20 space-y-1.5 text-xs">
                                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <Badge className={item.connected ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px]' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[10px]'}>
                                                                {item.connected ? '✓ ' : '✗ '}{item.outcome}
                                                            </Badge>
                                                            {item.source === 'callmetrics' && (
                                                                <Badge variant="secondary" className="text-[9px]">Call Metrics</Badge>
                                                            )}
                                                            {item.verificationStatus === 'provider_confirmed' && (
                                                                <Badge variant="outline" className="text-[9px] border-emerald-500/40 text-emerald-700">Verified</Badge>
                                                            )}
                                                            <span className="font-bold text-foreground">{item.agentName}</span>
                                                            {item.durationSeconds > 0 && (
                                                                <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-500/10 px-1.5 py-0.5 rounded">
                                                                    {item.durationFormatted}
                                                                </span>
                                                            )}
                                                            {item.gapSincePrevLabel && (
                                                                <span className="text-[10px] text-muted-foreground">
                                                                    (after {item.gapSincePrevLabel})
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            {item.hasRecording && item.recordingUrl && (
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant={isModalPlaying ? 'default' : 'outline'}
                                                                    onClick={() => setPlayingModalRecId(isModalPlaying ? null : item.id)}
                                                                    className="h-6 px-2 text-[10px] font-bold rounded-md"
                                                                >
                                                                    <Mic className="h-3 w-3 mr-1" /> {isModalPlaying ? 'Hide' : 'Play Recording'}
                                                                </Button>
                                                            )}
                                                            <span className="text-[11px] text-muted-foreground font-medium">
                                                                {format(new Date(item.timestamp), 'dd MMM yyyy, h:mm:ss a')}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {isModalPlaying && item.recordingUrl && (
                                                        <audio controls preload="metadata" className="w-full h-9 pt-1" src={item.recordingUrl}>
                                                            <a href={item.recordingUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">
                                                                Open recording
                                                            </a>
                                                        </audio>
                                                    )}

                                                    {(item.note || item.disposition) && (
                                                        <p className="text-xs text-foreground/85 flex items-start gap-1.5 pt-0.5">
                                                            <MessageSquare className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                                                            <span>{item.note || item.disposition}</span>
                                                        </p>
                                                    )}
                                                    {item.nextFollowUpAt && (
                                                        <p className="text-[10px] font-semibold text-indigo-600 flex items-center gap-1 pt-0.5">
                                                            <Calendar className="h-3 w-3" />
                                                            Next Follow-up scheduled: {format(new Date(item.nextFollowUpAt), 'dd MMM yyyy, h:mm a')}
                                                        </p>
                                                    )}
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}

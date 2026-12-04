import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
    Flame,
    Zap,
    CalendarClock,
    AlertTriangle,
    RotateCcw,
    PhoneCall,
    PhoneForwarded,
    Search,
    RefreshCw,
    Clock,
    UserCheck,
    CheckCircle2,
    FileText,
    ChevronRight,
    Sparkles,
    Eye
} from 'lucide-react'
import api from '@/lib/api-client'
import { useToast } from '@/hooks/use-toast'
import { useAppStore } from '@/store'
import { formatCurrency } from '@/lib/utils'
import { mapLead } from '@/lib/mappers'
import { FollowUpDialog } from '@/components/leads/follow-up-dialog'
import { LeadDetailsDialog } from '@/components/leads/lead-details-dialog'
import type { Lead, PipelineStage } from '@/types'

export type ActionPlanBucketKey =
    | 'all'
    | 'hot_signals'
    | 'new_leads_sla'
    | 'today_followups'
    | 'overdue_followups'
    | 'smart_retry'

export interface ActionPlanLeadItem {
    id: string
    name: string
    company: string
    phone: string
    email: string
    stage: string
    value: number
    source: string
    project: string
    assignedTo: string
    assignedToName: string
    totalCalls: number
    connectedCalls: number
    callsOnDay: number
    lastOutcome: string
    lastNote: string
    lastCallAt: string | null
    reminderDate: string | null
    idleLabel: string
    recordingsCount: number
    latestRecordingUrl: string
    priorityLevel: 1 | 2 | 3 | 4 | 5
    priorityKey: Exclude<ActionPlanBucketKey, 'all'>
    priorityLabel: string
    badgeText: string
    actionReason: string
    hotQuotation?: {
        id: string
        quotationNumber: string
        grandTotal: number
        viewCount: number
        lastViewedAt: string
        minsAgo: number
    }
    slaBreached?: boolean
    waitMinutes?: number
    slaRemainingMinutes?: number
    scheduledTimeLabel?: string
    isEarlierToday?: boolean
    overdueLabel?: string
    recommendedSlotShort?: string
    recommendedSlotLabel?: string
    bestSlotNow?: boolean
    throttledToday?: boolean
}

export interface TelecallerDailyWorkspaceProps {
    agents?: Array<{ userId?: string; id?: string; _id?: string; name: string }>
    selectedAgentId?: string
    isAdminOrOwner?: boolean
    stages?: PipelineStage[]
    onOpenLead?: (leadId: string) => void
    onOpenFollowUp?: (leadId: string) => void
    refreshSignal?: number
    compactHeight?: boolean
}

const PRIORITY_META: Array<{
    key: Exclude<ActionPlanBucketKey, 'all'>
    step: number
    title: string
    subtitle: string
    countKey: string
    icon: any
    pillActive: string
    pillIdle: string
    sectionAccent: string
    badgeStyle: string
}> = [
    {
        key: 'hot_signals',
        step: 1,
        title: 'Hot Signals',
        subtitle: 'Quotation link opened (last 1 hr)',
        countKey: 'hotSignals',
        icon: Flame,
        pillActive: 'bg-rose-600 text-white border-rose-600 shadow-sm',
        pillIdle: 'bg-card hover:bg-rose-500/5 border-border/60 text-foreground',
        sectionAccent: 'border-l-4 border-l-rose-500 bg-rose-500/[0.03]',
        badgeStyle: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    },
    {
        key: 'new_leads_sla',
        step: 2,
        title: 'New Leads (15m SLA)',
        subtitle: 'Fresh leads · 1st call pending',
        countKey: 'newLeadsSla',
        icon: Zap,
        pillActive: 'bg-amber-600 text-white border-amber-600 shadow-sm',
        pillIdle: 'bg-card hover:bg-amber-500/5 border-border/60 text-foreground',
        sectionAccent: 'border-l-4 border-l-amber-500 bg-amber-500/[0.03]',
        badgeStyle: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    },
    {
        key: 'today_followups',
        step: 3,
        title: "Today's Follow-ups",
        subtitle: 'Time-slot order (11 AM, 11:30 AM...)',
        countKey: 'todayFollowups',
        icon: CalendarClock,
        pillActive: 'bg-blue-600 text-white border-blue-600 shadow-sm',
        pillIdle: 'bg-card hover:bg-blue-500/5 border-border/60 text-foreground',
        sectionAccent: 'border-l-4 border-l-blue-500 bg-blue-500/[0.03]',
        badgeStyle: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
    },
    {
        key: 'overdue_followups',
        step: 4,
        title: 'Overdue Follow-ups',
        subtitle: 'Missed yesterday or earlier',
        countKey: 'overdueFollowups',
        icon: AlertTriangle,
        pillActive: 'bg-red-600 text-white border-red-600 shadow-sm',
        pillIdle: 'bg-card hover:bg-red-500/5 border-border/60 text-foreground',
        sectionAccent: 'border-l-4 border-l-red-600 bg-red-500/[0.04]',
        badgeStyle: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
    },
    {
        key: 'smart_retry',
        step: 5,
        title: 'Smart Retry Pool',
        subtitle: 'No-pickup leads · Alternate time slot',
        countKey: 'smartRetry',
        icon: RotateCcw,
        pillActive: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
        pillIdle: 'bg-card hover:bg-indigo-500/5 border-border/60 text-foreground',
        sectionAccent: 'border-l-4 border-l-indigo-500 bg-indigo-500/[0.03]',
        badgeStyle: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
    }
]

const EMPTY_AGENTS: Array<{ userId?: string; id?: string; _id?: string; name: string }> = []
const EMPTY_STAGES: PipelineStage[] = []

export function TelecallerDailyWorkspace({
    agents = EMPTY_AGENTS,
    selectedAgentId = 'all',
    isAdminOrOwner,
    stages = EMPTY_STAGES,
    onOpenLead,
    onOpenFollowUp,
    refreshSignal = 0,
    compactHeight = false
}: TelecallerDailyWorkspaceProps) {
    const { toast } = useToast()
    const { currentUser, users } = useAppStore()
    const isAdmin = isAdminOrOwner ?? (currentUser?.role === 'admin' || currentUser?.role === 'owner')

    const [agentFilter, setAgentFilter] = useState<string>(selectedAgentId || 'all')
    const [activeBucket, setActiveBucket] = useState<ActionPlanBucketKey>('all')
    const [searchQuery, setSearchQuery] = useState<string>('')
    const [loading, setLoading] = useState<boolean>(true)
    const [plan, setPlan] = useState<any>(null)
    const [dialingId, setDialingId] = useState<string | null>(null)

    // Standalone modal fallbacks when rendered outside LeadsPage (e.g., SalesDashboardPage)
    const [standaloneStages, setStandaloneStages] = useState<PipelineStage[]>(stages)
    const [modalLead, setModalLead] = useState<Lead | null>(null)
    const [isDetailsOpen, setIsDetailsOpen] = useState<boolean>(false)
    const [followUpModalLead, setFollowUpModalLead] = useState<Lead | null>(null)
    const [isFollowUpOpen, setIsFollowUpOpen] = useState<boolean>(false)

    useEffect(() => {
        if (selectedAgentId) setAgentFilter(selectedAgentId)
    }, [selectedAgentId])

    useEffect(() => {
        if (stages.length > 0) {
            setStandaloneStages(stages)
            return
        }
        api.get('/leads/stages')
            .then((res) => {
                if (Array.isArray(res.data)) setStandaloneStages(res.data)
            })
            .catch(() => {})
    }, [stages])

    const agentOptions = useMemo(() => {
        const list = (agents && agents.length > 0 ? agents : users || []).filter((u: any) => u?.role !== 'client')
        const seen = new Set<string>()
        const out: Array<{ id: string; name: string }> = []
        list.forEach((u: any) => {
            const id = String(u.userId || u.id || u._id || '').trim()
            const name = String(u.name || '').trim()
            if (!id || !name || seen.has(id)) return
            seen.add(id)
            out.push({ id, name })
        })
        return out
    }, [agents, users])

    const fetchActionPlan = useCallback(async (silent = false) => {
        try {
            if (!silent) setLoading(true)
            const params = new URLSearchParams()
            if (isAdmin && agentFilter && agentFilter !== 'all') {
                params.set('agentId', agentFilter)
            }
            const qs = params.toString() ? `?${params.toString()}` : ''
            const res = await api.get(`/sales-analytics/daily-action-plan${qs}`)
            setPlan(res.data)
        } catch (err) {
            console.error('Failed to load Telecaller Daily Workspace:', err)
        } finally {
            if (!silent) setLoading(false)
        }
    }, [isAdmin, agentFilter])

    useEffect(() => {
        fetchActionPlan()
    }, [fetchActionPlan, refreshSignal])

    // Real-time refresh when quotation hot signal arrives + gentle 60s sync
    useEffect(() => {
        const onHotRefresh = () => fetchActionPlan(true)
        window.addEventListener('crm-action-plan-refresh', onHotRefresh)
        const timer = window.setInterval(() => fetchActionPlan(true), 60000)
        return () => {
            window.removeEventListener('crm-action-plan-refresh', onHotRefresh)
            window.clearInterval(timer)
        }
    }, [fetchActionPlan])

    const handleDialLead = async (item: ActionPlanLeadItem) => {
        if (!item.phone) {
            toast({ title: 'Phone number missing', description: 'No phone number is saved for this lead.', variant: 'destructive' })
            return
        }
        try {
            setDialingId(item.id)
            const res = await api.post(`/leads/${item.id}/dispatch-call`)
            if (res.data?.dispatched) {
                toast({
                    title: 'Call Dispatched',
                    description: `${item.name} (${item.phone}) has been dispatched to your CallMetrics app.`
                })
            } else {
                window.open(`tel:${item.phone}`, '_self')
                toast({
                    title: 'Ready to Dial',
                    description: `${item.name} · ${item.phone} is ready to dial.`
                })
            }
        } catch {
            window.open(`tel:${item.phone}`, '_self')
        } finally {
            setDialingId(null)
        }
    }

    const openLeadModal = async (leadId: string, mode: 'details' | 'followup') => {
        if (mode === 'followup' && onOpenFollowUp) {
            onOpenFollowUp(leadId)
            return
        }
        if (mode === 'details' && onOpenLead) {
            onOpenLead(leadId)
            return
        }
        try {
            const res = await api.get(`/leads/${leadId}`)
            const mapped = mapLead(res.data)
            if (mode === 'followup') {
                setFollowUpModalLead(mapped)
                setIsFollowUpOpen(true)
            } else {
                setModalLead(mapped)
                setIsDetailsOpen(true)
            }
        } catch {
            toast({ title: 'Error', description: 'Unable to load lead details.', variant: 'destructive' })
        }
    }

    const handleStandaloneSaveFollowUp = async (leadId: string, payload: any) => {
        const res = await api.post(`/leads/${leadId}/followups`, payload)
        toast({ title: 'Saved', description: 'Call / Follow-up updated successfully!' })
        await fetchActionPlan(true)
        return mapLead(res.data)
    }

    const handleStandaloneAddActivity = async (leadId: string, content: string, outcome?: string) => {
        const res = await api.post(`/leads/${leadId}/activities`, { content, outcome })
        await fetchActionPlan(true)
        return mapLead(res.data)
    }

    const counts = plan?.counts || {}
    const buckets: Record<string, ActionPlanLeadItem[]> = plan?.buckets || {}

    const matchesSearch = useCallback((item: ActionPlanLeadItem) => {
        const q = searchQuery.trim().toLowerCase()
        if (!q) return true
        return (
            String(item.name || '').toLowerCase().includes(q) ||
            String(item.company || '').toLowerCase().includes(q) ||
            String(item.phone || '').toLowerCase().includes(q) ||
            String(item.actionReason || '').toLowerCase().includes(q) ||
            String(item.assignedToName || '').toLowerCase().includes(q)
        )
    }, [searchQuery])

    const visibleSections = useMemo(() => {
        const metaList = activeBucket === 'all'
            ? PRIORITY_META
            : PRIORITY_META.filter((m) => m.key === activeBucket)

        return metaList
            .map((meta) => ({
                meta,
                items: (buckets[meta.key] || []).filter(matchesSearch)
            }))
            .filter((sec) => activeBucket !== 'all' || sec.items.length > 0)
    }, [activeBucket, buckets, matchesSearch])

    const spotlightLead: ActionPlanLeadItem | null = useMemo(() => {
        for (const sec of visibleSections) {
            if (sec.items.length > 0) return sec.items[0]
        }
        return null
    }, [visibleSections])

    const totalVisible = visibleSections.reduce((sum, sec) => sum + sec.items.length, 0)

    return (
        <div className={`flex flex-col gap-4 ${compactHeight ? '' : 'h-full min-h-0 overflow-y-auto custom-scrollbar pr-1 pb-4'}`}>
            {/* 1. Clean Top Header Bar */}
            <Card className="p-4 rounded-2xl border border-border/60 bg-card shadow-xs shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                            <Sparkles className="h-4 w-4 text-primary" />
                            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-foreground">
                                Today&apos;s Action Plan
                            </h2>
                            {plan?.currentSlotLabel && (
                                <Badge variant="outline" className="text-[11px] font-bold bg-primary/10 text-primary border-primary/25">
                                    <Clock className="h-3 w-3 mr-1" />
                                    {plan.currentSlotLabel}
                                </Badge>
                            )}
                            <Badge variant="secondary" className="text-[11px] font-bold">
                                {counts.totalInQueue ?? 0} Calls Pending
                            </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground font-medium">
                            Auto-sorted calling queue — work top to bottom from Priority 1 to Priority 5.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-48 sm:w-56">
                            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search name or phone..."
                                className="h-8 pl-8 rounded-xl text-xs font-medium bg-background"
                            />
                        </div>

                        {isAdmin && agentOptions.length > 0 && (
                            <Select value={agentFilter} onValueChange={setAgentFilter}>
                                <SelectTrigger className="h-8 w-44 rounded-xl text-xs font-semibold bg-background">
                                    <div className="flex items-center gap-1.5 truncate">
                                        <UserCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                                        <SelectValue placeholder="All Telecallers" />
                                    </div>
                                </SelectTrigger>
                                <SelectContent className="rounded-xl text-xs max-h-60">
                                    <SelectItem value="all" className="text-xs font-bold">
                                        All Telecallers
                                    </SelectItem>
                                    {agentOptions.map((a) => (
                                        <SelectItem key={a.id} value={a.id} className="text-xs font-semibold">
                                            {a.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}

                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => fetchActionPlan()}
                            disabled={loading}
                            className="h-8 px-3 rounded-xl text-xs font-bold"
                        >
                            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                            Refresh
                        </Button>
                    </div>
                </div>

                {/* 2. 5 Priority Filter Cards (Clutter-Free) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-3.5">
                    <button
                        type="button"
                        onClick={() => setActiveBucket('all')}
                        className={`text-left p-2.5 rounded-xl border transition-all ${
                            activeBucket === 'all'
                                ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                                : 'bg-background hover:bg-muted/50 border-border/60 text-foreground'
                        }`}
                    >
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">All Order</span>
                            <span className="text-sm font-extrabold">{counts.totalInQueue ?? 0}</span>
                        </div>
                        <p className={`text-[10px] mt-0.5 truncate ${activeBucket === 'all' ? 'text-primary-foreground/85' : 'text-muted-foreground'}`}>
                            Complete P1 → P5 queue
                        </p>
                    </button>

                    {PRIORITY_META.map((meta) => {
                        const Icon = meta.icon
                        const isActive = activeBucket === meta.key
                        const cnt = Number(counts[meta.countKey] ?? 0)
                        return (
                            <button
                                key={meta.key}
                                type="button"
                                onClick={() => setActiveBucket(isActive ? 'all' : meta.key)}
                                className={`text-left p-2.5 rounded-xl border transition-all ${
                                    isActive ? meta.pillActive : meta.pillIdle
                                }`}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="flex items-center gap-1 text-[11px] font-bold truncate">
                                        <Icon className="h-3.5 w-3.5 shrink-0" />
                                        <span className="truncate">{meta.step}. {meta.title}</span>
                                    </span>
                                    <span className="text-sm font-extrabold shrink-0">{cnt}</span>
                                </div>
                                <p className={`text-[10px] mt-0.5 truncate ${isActive ? 'text-white/85' : 'text-muted-foreground'}`}>
                                    {meta.subtitle}
                                </p>
                            </button>
                        )
                    })}
                </div>
            </Card>

            {/* 3. Next Call Spotlight Card */}
            {!loading && spotlightLead && (
                <Card className="p-4 rounded-2xl border-2 border-primary/30 bg-gradient-to-r from-primary/[0.06] via-card to-card shadow-xs shrink-0">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <Badge className="bg-primary text-primary-foreground text-[10px] font-extrabold uppercase tracking-wider">
                                    Next Call Up
                                </Badge>
                                <Badge variant="outline" className="text-[10px] font-bold">
                                    {spotlightLead.priorityLabel}
                                </Badge>
                                <span className="text-[11px] font-bold text-primary">
                                    {spotlightLead.badgeText}
                                </span>
                            </div>

                            <div className="flex items-baseline gap-2 flex-wrap">
                                <h3 className="text-base sm:text-lg font-extrabold text-foreground truncate">
                                    {spotlightLead.name}
                                </h3>
                                {spotlightLead.company && (
                                    <span className="text-xs font-semibold text-muted-foreground">
                                        · {spotlightLead.company}
                                    </span>
                                )}
                                {spotlightLead.phone && (
                                    <span className="text-xs font-bold text-foreground bg-muted px-2 py-0.5 rounded-md">
                                        {spotlightLead.phone}
                                    </span>
                                )}
                                {spotlightLead.value > 0 && (
                                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                        {formatCurrency(spotlightLead.value)}
                                    </span>
                                )}
                            </div>

                            <p className="text-xs font-medium text-foreground/90">
                                {spotlightLead.actionReason}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button
                                size="sm"
                                onClick={() => handleDialLead(spotlightLead)}
                                disabled={dialingId === spotlightLead.id}
                                className="h-9 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                            >
                                <PhoneCall className="h-3.5 w-3.5 mr-1.5" />
                                {dialingId === spotlightLead.id ? 'Connecting...' : 'Call Now'}
                            </Button>
                            <Button
                                size="sm"
                                variant="default"
                                onClick={() => openLeadModal(spotlightLead.id, 'followup')}
                                className="h-9 px-4 rounded-xl text-xs font-bold"
                            >
                                <PhoneForwarded className="h-3.5 w-3.5 mr-1.5" />
                                Log Outcome
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openLeadModal(spotlightLead.id, 'details')}
                                className="h-9 px-3 rounded-xl text-xs font-semibold"
                            >
                                Details
                                <ChevronRight className="h-3.5 w-3.5 ml-1" />
                            </Button>
                        </div>
                    </div>
                </Card>
            )}

            {/* 4. Priority Sections List */}
            {loading && !plan ? (
                <Card className="p-10 rounded-2xl border border-border/50 text-center text-xs font-semibold text-muted-foreground">
                    Loading Today&apos;s Action Plan...
                </Card>
            ) : totalVisible === 0 ? (
                <Card className="p-10 rounded-2xl border border-border/50 text-center space-y-2">
                    <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
                    <h3 className="text-sm font-extrabold text-foreground">
                        {searchQuery
                            ? 'No priority calls match your search'
                            : 'All caught up! No pending calls in this priority queue.'}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        {Number(counts.unscheduledOtherActive || 0) > 0
                            ? `${counts.unscheduledOtherActive} active lead(s) have no next follow-up date set — you can schedule them from Kanban or List view.`
                            : 'New leads and client quotation opens will appear here automatically.'}
                    </p>
                </Card>
            ) : (
                <div className="space-y-4">
                    {visibleSections.map(({ meta, items }) => {
                        const Icon = meta.icon
                        return (
                            <Card key={meta.key} className="rounded-2xl border border-border/60 bg-card overflow-hidden shadow-2xs">
                                <div className={`px-4 py-3 border-b border-border/50 flex flex-wrap items-center justify-between gap-2 ${meta.sectionAccent}`}>
                                    <div className="flex items-center gap-2 min-w-0">
                                        <Badge variant="outline" className={`text-[11px] font-extrabold px-2.5 py-0.5 ${meta.badgeStyle}`}>
                                            <Icon className="h-3.5 w-3.5 mr-1" />
                                            Priority {meta.step} — {meta.title}
                                        </Badge>
                                        <span className="text-xs font-medium text-muted-foreground truncate">
                                            {meta.subtitle}
                                        </span>
                                    </div>
                                    <span className="text-xs font-extrabold text-foreground">
                                        {items.length} {items.length === 1 ? 'Lead' : 'Leads'}
                                    </span>
                                </div>

                                {items.length === 0 ? (
                                    <div className="p-6 text-center text-xs text-muted-foreground">
                                        No pending leads in this priority.
                                    </div>
                                ) : (
                                    <div className="divide-y divide-border/40">
                                        {items.map((item, idx) => (
                                            <div
                                                key={item.id}
                                                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/25 transition-colors"
                                            >
                                                <div className="min-w-0 space-y-1 flex-1">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="text-[11px] font-bold text-muted-foreground w-5">
                                                            #{idx + 1}
                                                        </span>
                                                        <span className="text-sm font-extrabold text-foreground truncate">
                                                            {item.name}
                                                        </span>
                                                        {item.company && (
                                                            <span className="text-xs font-semibold text-muted-foreground truncate">
                                                                · {item.company}
                                                            </span>
                                                        )}
                                                        {item.phone && (
                                                            <span className="text-xs font-bold text-foreground/90 bg-muted/70 px-2 py-0.5 rounded-md">
                                                                {item.phone}
                                                            </span>
                                                        )}
                                                        <Badge variant="outline" className={`text-[10px] font-bold ${meta.badgeStyle}`}>
                                                            {item.badgeText}
                                                        </Badge>
                                                        {item.hotQuotation && (
                                                            <Badge variant="outline" className="text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30">
                                                                <Eye className="h-3 w-3 mr-1" />
                                                                {item.hotQuotation.viewCount} views
                                                            </Badge>
                                                        )}
                                                        {item.value > 0 && (
                                                            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                                                {formatCurrency(item.value)}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="flex items-center gap-3 flex-wrap pl-7 text-xs text-muted-foreground">
                                                        <span className="text-foreground/85 font-medium">
                                                            {item.actionReason}
                                                        </span>
                                                        {isAdmin && (
                                                            <span className="text-[11px] font-semibold">
                                                                · Agent: <strong className="text-foreground">{item.assignedToName}</strong>
                                                            </span>
                                                        )}
                                                        {item.totalCalls > 0 && (
                                                            <span className="text-[11px]">
                                                                · Calls: {item.totalCalls} ({item.connectedCalls} picked)
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => handleDialLead(item)}
                                                        disabled={dialingId === item.id}
                                                        className="h-8 px-3 rounded-xl text-xs font-bold border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                                                    >
                                                        <PhoneCall className="h-3.5 w-3.5 mr-1" />
                                                        Call
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        onClick={() => openLeadModal(item.id, 'followup')}
                                                        className="h-8 px-3 rounded-xl text-xs font-bold"
                                                    >
                                                        <FileText className="h-3.5 w-3.5 mr-1" />
                                                        Log Call
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        onClick={() => openLeadModal(item.id, 'details')}
                                                        className="h-8 px-2.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground"
                                                    >
                                                        Details
                                                    </Button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </Card>
                        )
                    })}
                </div>
            )}

            {/* Standalone Modals (used when rendered outside LeadsPage, e.g. SalesDashboard) */}
            {!onOpenFollowUp && (
                <FollowUpDialog
                    lead={followUpModalLead}
                    isOpen={isFollowUpOpen}
                    onClose={() => { setIsFollowUpOpen(false); setFollowUpModalLead(null) }}
                    stages={standaloneStages}
                    onSaveFollowUp={handleStandaloneSaveFollowUp}
                />
            )}

            {!onOpenLead && (
                <LeadDetailsDialog
                    lead={modalLead}
                    isOpen={isDetailsOpen}
                    onClose={() => setIsDetailsOpen(false)}
                    onUpdate={(updated) => {
                        setModalLead(updated)
                        fetchActionPlan(true)
                    }}
                    onOpenFollowUp={(ld) => {
                        setIsDetailsOpen(false)
                        setFollowUpModalLead(ld)
                        setIsFollowUpOpen(true)
                    }}
                    onDelete={async (id) => {
                        await api.delete(`/leads/${id}`)
                        setIsDetailsOpen(false)
                        fetchActionPlan(true)
                    }}
                    onAddActivity={handleStandaloneAddActivity}
                    isAdminOrOwner={isAdmin}
                    users={users}
                />
            )}
        </div>
    )
}

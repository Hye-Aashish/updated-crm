import { useState, useEffect } from 'react'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
    Bell, Trash2, Edit2, Check, X, Star, MessageSquare, PhoneCall,
    Clock, Calendar, UserCheck, AlertTriangle, PhoneOff, Mail, CheckCircle2, Loader2,
    Mic, Smartphone, Sparkles
} from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { formatCurrency } from '@/lib/utils'
import type { Lead, PipelineStage, User } from '@/types'
import api from '@/lib/api-client'
import { useToast } from '@/hooks/use-toast'
import { mapLead } from '@/lib/mappers'
import { format } from 'date-fns'

const formatCallDuration = (seconds: number) => {
    const total = Math.max(0, Number(seconds) || 0)
    const mins = Math.floor(total / 60)
    const secs = total % 60
    return `${mins}:${String(secs).padStart(2, '0')}`
}

const formatCallDateTime = (value?: string | Date) => {
    if (!value) return '—'
    try {
        return format(new Date(value), 'MMM d, yyyy · h:mm a')
    } catch {
        return '—'
    }
}

interface LeadDetailsPanelProps {
    lead: Lead
    stages?: PipelineStage[]
    onUpdate: (updatedLead: Lead) => void
    onOpenFollowUp?: (lead: Lead) => void
    onDelete: (leadId: string) => void
    onAddActivity: (leadId: string, content: string, outcome?: string) => Promise<any>
    isAdminOrOwner?: boolean
    users?: User[]
    onAssignLead?: (leadId: string, userId: string, userName: string) => Promise<any>
}

function ActivityItem({ activity }: { activity: any }) {
    const [expanded, setExpanded] = useState(false)
    const isWhatsApp = activity.content?.includes('[WhatsApp]') || activity.content?.toLowerCase().includes('whatsapp') || activity.outcome?.toLowerCase().includes('whatsapp')
    const isLong = activity.content?.length > 150 || (activity.content?.match(/\n/g) || []).length >= 3

    const outcomeText = activity.outcome || activity.type || 'Interaction'
    
    let Icon = PhoneCall
    let badgeColor = 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20'

    if (outcomeText.includes('Not Answered')) {
        Icon = PhoneOff
        badgeColor = 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20'
    } else if (outcomeText.includes('WhatsApp')) {
        Icon = MessageSquare
        badgeColor = 'bg-green-500/10 text-green-700 dark:text-green-300 border-green-500/20'
    } else if (outcomeText.includes('Email')) {
        Icon = Mail
        badgeColor = 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/20'
    } else if (outcomeText.includes('Meeting')) {
        Icon = Calendar
        badgeColor = 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20'
    } else if (outcomeText.includes('Connected') || outcomeText.includes('Successful')) {
        Icon = CheckCircle2
        badgeColor = 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
    } else if (outcomeText.includes('Busy') || outcomeText.includes('Later')) {
        Icon = Clock
        badgeColor = 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20'
    }

    return (
        <div className="p-3.5 rounded-xl border border-border/40 bg-card/60 space-y-2 relative hover:bg-muted/20 transition-colors">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-[10px] font-bold px-2 py-0.5 border flex items-center gap-1.5 ${badgeColor}`}>
                        <Icon className="h-3 w-3" />
                        <span>{outcomeText}</span>
                    </Badge>
                    {activity.createdByName && (
                        <span className="text-[10px] font-bold text-muted-foreground">
                            by {activity.createdByName}
                        </span>
                    )}
                </div>
                <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                    {activity.createdAt ? format(new Date(activity.createdAt), 'MMM d, h:mm a') : ''}
                </span>
            </div>

            <p className={`text-xs font-medium text-foreground break-words whitespace-pre-wrap leading-relaxed ${!expanded && isLong ? 'line-clamp-3' : ''}`}>
                {activity.content}
            </p>

            {isLong && (
                <button
                    onClick={() => setExpanded(!expanded)}
                    className="text-[10px] text-primary font-bold hover:underline uppercase tracking-wider self-start"
                >
                    {expanded ? 'Show Less' : 'Read More'}
                </button>
            )}

            {activity.nextFollowUpDate && (
                <div className="pt-2 border-t border-border/20 flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    <Clock className="h-3 w-3" />
                    <span>Next Follow-up set for: {format(new Date(activity.nextFollowUpDate), 'MMM d, yyyy h:mm a')}</span>
                </div>
            )}
        </div>
    )
}

export function LeadDetailsPanel({
    lead,
    stages,
    onUpdate,
    onOpenFollowUp,
    onDelete,
    onAddActivity,
    isAdminOrOwner = false,
    users = [],
    onAssignLead
}: LeadDetailsPanelProps) {
    const { toast } = useToast()
    const [newActivityContent, setNewActivityContent] = useState('')
    const [newActivityOutcome, setNewActivityOutcome] = useState('Note Added')
    const [reminderDate, setReminderDate] = useState('')
    const [reminderTone, setReminderTone] = useState('default')
    const [sendReminderToApp, setSendReminderToApp] = useState(false)
    const [newTagInput, setNewTagInput] = useState('')
    const [savingNote, setSavingNote] = useState(false)
    
    const [isEditing, setIsEditing] = useState(false)
    const [editForm, setEditForm] = useState<Partial<Lead>>(lead)

    useEffect(() => {
        setEditForm(lead)
        setIsEditing(false)
    }, [lead])

    useEffect(() => {
        if (lead?.reminder?.date) {
            try {
                const date = new Date(lead.reminder.date)
                const localIso = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().slice(0, 16)
                setReminderDate(localIso)
                setReminderTone(lead.reminder.tone || 'default')
            } catch (e) {
                setReminderDate('')
            }
        } else {
            setReminderDate('')
            setReminderTone('default')
        }
    }, [lead])

    const handleSetReminder = async () => {
        const targetId = lead?.id || lead?._id
        if (!targetId || !reminderDate) return
        try {
            const payload = {
                reminder: {
                    date: new Date(reminderDate),
                    tone: reminderTone,
                    completed: false
                },
                sendToApp: Boolean(sendReminderToApp)
            }
            await api.put(`/leads/${targetId}`, payload)
            onUpdate({ ...lead, reminder: payload.reminder })
            toast({
                description: sendReminderToApp
                    ? 'Reminder saved and queued to Call Metrics (if integration is configured).'
                    : 'Reminder set successfully'
            })
        } catch (error) {
            console.error("Set Reminder Error:", error)
            toast({ title: "Error", description: "Failed to set reminder", variant: "destructive" })
        }
    }

    const handleSaveEdit = async () => {
        const targetId = lead?.id || lead?._id
        if (!targetId) return
        try {
            const targetUser = users.find(u => (u.id || (u as any)._id) === editForm.assignedTo)
            const payload = {
                name: editForm.name,
                company: editForm.company,
                value: editForm.value,
                source: editForm.source,
                email: editForm.email,
                phone: editForm.phone,
                project: editForm.project,
                assignedTo: editForm.assignedTo,
                assignedToName: targetUser?.name || editForm.assignedToName,
                customFields: editForm.customFields
            }
            const res = await api.put(`/leads/${targetId}`, payload)
            onUpdate(mapLead(res.data))
            setIsEditing(false)
            toast({ description: "Lead updated successfully" })
        } catch (error) {
            console.error("Update Lead Error:", error)
            toast({ title: "Error", description: "Failed to update lead", variant: "destructive" })
        }
    }

    const handleAddNote = async () => {
        const targetId = lead?.id || lead?._id
        if (!targetId || !newActivityContent.trim()) return
        setSavingNote(true)
        try {
            const updatedLead = await onAddActivity(targetId, newActivityContent, newActivityOutcome)
            if (updatedLead) {
                onUpdate(updatedLead)
                setNewActivityContent('')
                setNewActivityOutcome('Note Added')
            }
        } catch (error) {
            console.error("Add Note Error:", error)
        } finally {
            setSavingNote(false)
        }
    }

    const handleAddTag = async () => {
        const targetId = lead?.id || lead?._id
        if (!newTagInput.trim() || !targetId) return
        const cleanTag = newTagInput.trim().toUpperCase()
        if ((lead.tags || []).includes(cleanTag)) {
            setNewTagInput('')
            return
        }
        const updatedTags = [...(lead.tags || []), cleanTag]
        try {
            const res = await api.put(`/leads/${targetId}`, { tags: updatedTags })
            onUpdate(mapLead(res.data))
            setNewTagInput('')
            toast({ description: `Tag "${cleanTag}" added` })
        } catch (err) {
            console.error("Add Tag Error:", err)
            toast({ title: "Error", description: "Failed to add tag", variant: "destructive" })
        }
    }

    const handleRemoveTag = async (tagToRemove: string) => {
        const targetId = lead?.id || lead?._id
        if (!targetId) return
        const updatedTags = (lead.tags || []).filter(t => t !== tagToRemove)
        try {
            const res = await api.put(`/leads/${targetId}`, { tags: updatedTags })
            onUpdate(mapLead(res.data))
            toast({ description: `Tag "${tagToRemove}" removed` })
        } catch (err) {
            console.error("Remove Tag Error:", err)
            toast({ title: "Error", description: "Failed to remove tag", variant: "destructive" })
        }
    }

    const [duplicates, setDuplicates] = useState<any[]>([])
    const [timeline, setTimeline] = useState<any[] | null>(null)
    const [callLogs, setCallLogs] = useState<any[]>([])
    const [expandedRecording, setExpandedRecording] = useState<string | null>(null)
    const [expandedTranscript, setExpandedTranscript] = useState<string | null>(null)
    const [sequences, setSequences] = useState<any[]>([])
    const [referredBy, setReferredBy] = useState((lead as any).referredBy || '')

    useEffect(() => {
        const id = lead?.id || (lead as any)?._id
        if (!id) return
        setReferredBy((lead as any).referredBy || '')
        api.get('/leads/duplicates', { params: { email: lead.email, phone: lead.phone, excludeId: id } })
            .then(res => setDuplicates(res.data?.duplicates || []))
            .catch(() => setDuplicates([]))
        api.get(`/leads/${id}/timeline`)
            .then(res => {
                setTimeline(res.data?.timeline || [])
                setCallLogs(res.data?.calls || (res.data?.timeline || []).filter((row: any) => row.kind === 'call'))
            })
            .catch(() => {
                setTimeline(null)
                setCallLogs([])
            })
        api.get('/sales-automation/sequences').then(res => setSequences(res.data || [])).catch(() => setSequences([]))
    }, [lead?.id, (lead as any)?._id, lead.email, lead.phone])

    const mergeDuplicate = async (dupId: string) => {
        const primaryId = lead?.id || (lead as any)?._id
        if (!primaryId) return
        try {
            const res = await api.post('/leads/merge', { primaryId, duplicateId: dupId })
            onUpdate(mapLead(res.data.primary))
            setDuplicates(d => d.filter(x => x._id !== dupId))
            toast({ description: 'Duplicate merged & archived' })
        } catch (e: any) {
            toast({ title: 'Merge failed', description: e.message, variant: 'destructive' })
        }
    }

    return (
        <div className="space-y-6">
            {duplicates.length > 0 && (
                <div className="rounded-xl border border-amber-300/50 bg-amber-50/80 dark:bg-amber-950/30 p-3 space-y-2">
                    <p className="text-xs font-extrabold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5" /> Possible duplicates ({duplicates.length})
                    </p>
                    {duplicates.map(d => (
                        <div key={d._id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-semibold">{d.company || d.name} · {d.email || d.phone}</span>
                            <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => mergeDuplicate(d._id)}>Merge</Button>
                        </div>
                    ))}
                </div>
            )}

            <div className="flex flex-row items-center justify-between border-b pb-4 gap-2">
                <div className="flex flex-col">
                    <h2 className="text-xl font-bold flex items-center gap-2">
                        {lead.company}
                    </h2>
                    <div className="flex items-center gap-1 mt-1" title="Lead Rating">
                        {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                                key={star}
                                className={`h-3.5 w-3.5 ${
                                    star <= (lead.rating || 0) 
                                    ? 'fill-yellow-400 text-yellow-500' 
                                    : 'text-muted-foreground/30'
                                }`}
                            />
                        ))}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {onOpenFollowUp && (
                        <Button
                            onClick={() => onOpenFollowUp(lead)}
                            className="h-9 px-4 font-bold text-xs bg-primary text-primary-foreground hover:bg-primary/90 shadow-md rounded-xl"
                        >
                            <PhoneCall className="mr-1.5 h-3.5 w-3.5" />
                            Log Follow-up
                        </Button>
                    )}

                    {isEditing ? (
                        <>
                            <Button variant="ghost" size="icon" onClick={() => { setIsEditing(false); setEditForm(lead) }} className="text-muted-foreground hover:bg-muted">
                                <X className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={handleSaveEdit} className="text-green-600 hover:bg-green-50 hover:text-green-700">
                                <Check className="h-4 w-4" />
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="ghost" size="icon" onClick={() => setIsEditing(true)} className="text-muted-foreground hover:bg-muted">
                                <Edit2 className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => onDelete(lead.id)} className="text-destructive hover:bg-destructive/10">
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {/* AI Priority Banner */}
            {lead.aiPriority && (
                <div className={`p-4 rounded-xl border flex flex-col gap-1.5 backdrop-blur-md text-xs font-sans ${
                    lead.aiPriority === 'green'
                        ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                        : lead.aiPriority === 'yellow'
                        ? 'bg-yellow-500/10 border-yellow-500/20 text-yellow-700 dark:text-yellow-400'
                        : 'bg-red-500/10 border-red-500/20 text-red-700 dark:text-red-400'
                }`}>
                    <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${
                            lead.aiPriority === 'green' ? 'bg-emerald-500' : lead.aiPriority === 'yellow' ? 'bg-yellow-500' : 'bg-red-500'
                        }`} />
                        <span className="font-bold uppercase tracking-wider text-[10px]">AI Priority Insights</span>
                    </div>
                    <p className="font-semibold leading-relaxed mt-0.5">{lead.aiPriorityReason || 'No interaction insights available.'}</p>
                </div>
            )}

            {/* Absent Telecaller Coverage Notice */}
            {lead.isFallbackFollowUp && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 flex items-start gap-2.5 text-xs font-sans">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <div>
                        <p className="font-bold">⚡ Absent Colleague Follow-up Coverage</p>
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                            The assigned telecaller ({lead.absentTelecallerName || 'team member'}) has not checked in today. Please make this follow-up call so the lead is attended promptly!
                        </p>
                    </div>
                </div>
            )}

            {/* Telecaller & Attribution Overview */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-primary/5 border border-primary/15 p-3.5 rounded-xl text-xs font-sans">
                <div className="space-y-1">
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Created By</Label>
                    <div className="flex items-center gap-1.5 font-bold text-foreground">
                        <UserCheck className="h-3.5 w-3.5 text-primary" />
                        <span>{lead.createdByName || 'Direct / System'}</span>
                    </div>
                    {lead.createdAt && (
                        <p className="text-[10px] text-muted-foreground">
                            {format(new Date(lead.createdAt), 'MMM d, yyyy h:mm a')}
                        </p>
                    )}
                </div>

                <div className="space-y-1">
                    <div className="flex items-center justify-between">
                        <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Managing Agent</Label>
                        {isAdminOrOwner && <span className="text-[9px] font-bold text-primary">Admin Control</span>}
                    </div>

                    {isAdminOrOwner && users.length > 0 ? (
                        <Select
                            value={lead.assignedTo || 'unassigned'}
                            onValueChange={async (val) => {
                                const targetId = lead.id || (lead as any)._id
                                if (val === 'unassigned') {
                                    if (onAssignLead) {
                                        const res = await onAssignLead(targetId, '', 'Unassigned')
                                        if (res) onUpdate(res)
                                    }
                                } else {
                                    const u = users.find(user => (user.id || (user as any)._id) === val)
                                    if (u && onAssignLead) {
                                        const res = await onAssignLead(targetId, val, u.name)
                                        if (res) onUpdate(res)
                                    }
                                }
                            }}
                        >
                            <SelectTrigger className="h-8 rounded-lg text-xs font-bold bg-card border-border/60">
                                <div className="flex items-center gap-1.5 truncate">
                                    <UserCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <SelectValue placeholder="Assign telecaller..." />
                                </div>
                            </SelectTrigger>
                            <SelectContent className="rounded-xl text-xs max-h-[220px]">
                                <SelectItem value="unassigned" className="text-xs font-semibold text-amber-600">
                                    ⚪ Pool (Unassigned)
                                </SelectItem>
                                {users.filter(u => u.role !== 'client').map(u => (
                                    <SelectItem key={u.id || (u as any)._id} value={u.id || (u as any)._id} className="text-xs font-semibold">
                                        {u.name} ({u.role})
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    ) : (
                        <>
                            <div className="font-bold text-foreground flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                <span>{lead.assignedToName || lead.createdByName || 'Unassigned'}</span>
                            </div>
                            {lead.assignedToName && lead.assignedToName !== lead.createdByName && (
                                <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                                    🎯 Assigned by Admin
                                </span>
                            )}
                        </>
                    )}
                </div>

                <div className="space-y-1">
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Last Spoke With / Called By</Label>
                    <div className="font-bold text-foreground flex items-center gap-1.5">
                        <PhoneCall className="h-3.5 w-3.5 text-blue-500" />
                        <span>{lead.lastContactedBy || (lead.lastFollowUpOutcome ? (lead.createdByName || 'Sales Team') : 'No calls yet')}</span>
                    </div>
                    {lead.lastFollowUpDate && (
                        <p className="text-[10px] text-muted-foreground">
                            {format(new Date(lead.lastFollowUpDate), 'MMM d, h:mm a')}
                        </p>
                    )}
                </div>
            </div>

            <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Calls &amp; recordings</h4>
                {callLogs.length === 0 ? (
                    <p className="text-xs text-muted-foreground rounded-xl border border-dashed p-4 text-center">
                        No synced calls yet. Calls from the Call Metrics app appear here with duration and recordings.
                    </p>
                ) : (
                    <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1 custom-scrollbar">
                        {callLogs.map((call) => {
                            const rowKey = String(call.id || call.at)
                            const isOutbound = call.direction !== 'inbound'
                            return (
                                <div key={rowKey} className="rounded-xl border border-border/60 bg-card p-3 shadow-xs space-y-2">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-sm font-bold text-foreground">
                                                    {call.title || (isOutbound ? 'Outgoing call' : 'Incoming call')}
                                                </span>
                                                {call.source === 'callmetrics' ? (
                                                    <Badge variant="secondary" className="text-[9px] h-4 px-1.5">Call Metrics</Badge>
                                                ) : null}
                                                {call.verificationStatus === 'provider_confirmed' ? (
                                                    <Badge variant="outline" className="text-[9px] h-4 px-1.5 border-emerald-500/40 text-emerald-700">Verified</Badge>
                                                ) : null}
                                            </div>
                                            <p className="text-[11px] text-muted-foreground">{formatCallDateTime(call.at)}</p>
                                            <p className="text-[11px] text-muted-foreground">
                                                {call.createdByName || 'Agent'} · {formatCallDuration(call.duration)} talk time
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {(call.transcriptSummary || call.transcriptText) ? (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-8 text-[11px] font-bold"
                                                    onClick={() => setExpandedTranscript(expandedTranscript === rowKey ? null : rowKey)}
                                                >
                                                    <Sparkles className="h-3.5 w-3.5 mr-1 text-violet-600" />
                                                    {expandedTranscript === rowKey ? 'Hide AI' : 'Transcript'}
                                                </Button>
                                            ) : null}
                                            {call.hasRecording && call.recordingUrl ? (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-8 text-[11px] font-bold shrink-0"
                                                    onClick={() => setExpandedRecording(expandedRecording === rowKey ? null : rowKey)}
                                                >
                                                    <Mic className="h-3.5 w-3.5 mr-1" />
                                                    {expandedRecording === rowKey ? 'Hide' : 'Play'}
                                                </Button>
                                            ) : (
                                                <span className="text-[10px] text-muted-foreground shrink-0 pt-1">No recording</span>
                                            )}
                                        </div>
                                    </div>
                                    {expandedRecording === rowKey && call.recordingUrl ? (
                                        <audio controls preload="metadata" className="w-full h-9" src={call.recordingUrl}>
                                            <a href={call.recordingUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">
                                                Open recording
                                            </a>
                                        </audio>
                                    ) : null}
                                    {expandedTranscript === rowKey && (call.transcriptSummary || call.transcriptText) ? (
                                        <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-2.5 space-y-1.5 text-xs">
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                                                    AI Call Transcript
                                                </span>
                                                <div className="flex items-center gap-1">
                                                    {call.transcriptLanguage ? (
                                                        <Badge variant="outline" className="text-[9px] h-4 px-1.5">{call.transcriptLanguage}</Badge>
                                                    ) : null}
                                                    {call.transcriptSentiment ? (
                                                        <Badge variant="secondary" className="text-[9px] h-4 px-1.5 capitalize">{call.transcriptSentiment}</Badge>
                                                    ) : null}
                                                </div>
                                            </div>
                                            {call.transcriptSummary ? (
                                                <p className="text-[11px] font-medium text-foreground">{call.transcriptSummary}</p>
                                            ) : null}
                                            {call.transcriptText ? (
                                                <pre className="text-[11px] text-muted-foreground whitespace-pre-wrap font-sans max-h-40 overflow-y-auto pt-1 border-t border-border/40">
                                                    {call.transcriptText}
                                                </pre>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            {lead.reminder?.date && !lead.reminder.completed ? (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-300">Scheduled follow-up (Call Metrics)</p>
                    <p className="text-sm font-bold text-foreground">{formatCallDateTime(lead.reminder.date)}</p>
                    <p className="text-[11px] text-muted-foreground">Tone: {lead.reminder.tone || 'default'} · synced when you save or log a follow-up</p>
                </div>
            ) : null}

            <div className="grid grid-cols-2 gap-4 bg-muted/30 p-4 rounded-xl border border-border/50">
                {isEditing && isAdminOrOwner && users.length > 0 && (
                    <div className="col-span-2">
                        <Label className="text-[10px] font-bold text-primary uppercase tracking-wider">Assign to Telecaller / Agent</Label>
                        <Select
                            value={editForm.assignedTo || 'unassigned'}
                            onValueChange={(val) => {
                                if (val === 'unassigned') {
                                    setEditForm({ ...editForm, assignedTo: '', assignedToName: 'Unassigned' })
                                } else {
                                    const u = users.find(user => (user.id || (user as any)._id) === val)
                                    setEditForm({ ...editForm, assignedTo: val, assignedToName: u?.name || '' })
                                }
                            }}
                        >
                            <SelectTrigger className="h-8 rounded-lg text-xs font-bold bg-background border-border/60 mt-1">
                                <div className="flex items-center gap-1.5 truncate">
                                    <UserCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <SelectValue placeholder="Assign telecaller..." />
                                </div>
                            </SelectTrigger>
                            <SelectContent className="rounded-xl text-xs max-h-[220px]">
                                <SelectItem value="unassigned" className="text-xs font-semibold text-amber-600">
                                    ⚪ Pool (Unassigned)
                                </SelectItem>
                                {users.filter(u => u.role !== 'client').map(u => (
                                    <SelectItem key={u.id || (u as any)._id} value={u.id || (u as any)._id} className="text-xs font-semibold">
                                        {u.name} ({u.role})
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Contact Name</Label>
                    {isEditing ? <Input value={editForm.name || ''} onChange={e => setEditForm({...editForm, name: e.target.value})} className="h-7 text-sm font-semibold mt-1" /> : <p className="font-semibold">{lead.name}</p>}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Project</Label>
                    {isEditing ? <Input value={editForm.project || ''} onChange={e => setEditForm({...editForm, project: e.target.value})} placeholder="e.g. Website" className="h-7 text-sm font-semibold mt-1" /> : <p className="font-semibold text-primary">{lead.project || '-'}</p>}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Company</Label>
                    {isEditing ? <Input value={editForm.company || ''} onChange={e => setEditForm({...editForm, company: e.target.value})} className="h-7 text-sm font-semibold mt-1" /> : <p className="font-semibold">{lead.company}</p>}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Deal Value</Label>
                    {isEditing ? <Input type="number" value={editForm.value || ''} onChange={e => setEditForm({...editForm, value: Number(e.target.value)})} className="h-7 text-sm font-semibold mt-1" /> : <p className="font-bold text-emerald-600 text-lg">{formatCurrency(lead.value)}</p>}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Source</Label>
                    {isEditing ? (
                        <Input value={editForm.source || ''} onChange={e => setEditForm({...editForm, source: e.target.value})} className="h-7 text-sm font-semibold mt-1" />
                    ) : (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge variant="secondary" className="font-bold text-[10px] uppercase tracking-wide">{lead.source}</Badge>
                            {(lead.formTitle || (lead.source && lead.source.startsWith('Form: '))) && (
                                <Badge className="bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 font-bold text-[10px]">
                                    📝 Form: {lead.formTitle || lead.source.replace('Form: ', '')}
                                </Badge>
                            )}
                        </div>
                    )}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Email</Label>
                    {isEditing ? <Input value={editForm.email || ''} onChange={e => setEditForm({...editForm, email: e.target.value})} className="h-7 text-sm font-medium mt-1" /> : <p className="font-medium text-sm truncate">{lead.email || '-'}</p>}
                </div>
                <div>
                    <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Phone</Label>
                    {isEditing ? (
                        <Input value={editForm.phone || ''} onChange={e => setEditForm({...editForm, phone: e.target.value})} className="h-7 text-sm font-medium mt-1" />
                    ) : (
                        <div className="flex items-center gap-2 mt-1">
                            <p className="font-medium text-sm">{lead.phone || '-'}</p>
                            {lead.phone && (
                                <a
                                    href={`https://wa.me/${String(lead.phone).replace(/\D/g, '')}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-[10px] font-bold bg-green-500/10 text-green-600 hover:bg-green-500 hover:text-white px-2 py-0.5 rounded-full transition-all border border-green-500/30"
                                >
                                    <MessageSquare className="h-3 w-3" />
                                    <span>WhatsApp</span>
                                </a>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Follow-up Summary Banner */}
            {(lead.lastFollowUpOutcome || lead.lastNote || (lead.activities && lead.activities.length > 0)) && (
                <div className="p-3.5 bg-card border border-border/60 rounded-xl space-y-1">
                    <div className="flex items-center justify-between">
                        <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Last Interaction Summary</Label>
                        <Badge variant="outline" className="text-[10px] font-bold">
                            {lead.lastFollowUpOutcome || lead.activities?.[lead.activities.length - 1]?.outcome || 'Note Added'}
                        </Badge>
                    </div>
                    {(lead.lastNote || lead.activities?.[lead.activities.length - 1]?.content) && (
                        <p className="text-xs font-semibold text-foreground">
                            "{lead.lastNote || lead.activities?.[lead.activities.length - 1]?.content}"
                        </p>
                    )}
                    {(lead.lastFollowUpDate || lead.activities?.[lead.activities.length - 1]?.createdAt) && (
                        <p className="text-[10px] text-muted-foreground">
                            Logged on {format(new Date(lead.lastFollowUpDate || lead.activities?.[lead.activities.length - 1]?.createdAt), 'MMM d, yyyy h:mm a')}
                        </p>
                    )}
                </div>
            )}

            {/* Tag Editor Section */}
            <div className="p-4 bg-muted/20 border border-border/40 rounded-xl space-y-2">
                <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">Lead Tags</Label>
                <div className="flex flex-wrap gap-2 items-center">
                    {(lead.tags || []).map((tag) => (
                        <Badge key={tag} variant="secondary" className="flex items-center gap-1 font-bold text-[10px] uppercase tracking-wide py-1 px-2.5 bg-secondary text-secondary-foreground border border-border/60">
                            {tag}
                            <button onClick={() => handleRemoveTag(tag)} className="text-muted-foreground hover:text-foreground text-[10px] ml-1 font-bold">×</button>
                        </Badge>
                    ))}
                    <input
                        type="text"
                        placeholder="+ Add tag (Enter)"
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault()
                                handleAddTag()
                            }
                        }}
                        onBlur={() => {
                            if (newTagInput.trim()) handleAddTag()
                        }}
                        className="border border-border/50 bg-transparent text-xs rounded-md px-2 py-0.5 outline-none focus:border-primary/50 w-28"
                    />
                </div>
            </div>

            {/* Referral + sequence enrollment */}
            <div className="space-y-3 pt-4 border-t">
                <h4 className="font-bold text-sm">Referral / Partner</h4>
                <div className="flex gap-2">
                    <Input
                        value={referredBy}
                        onChange={e => setReferredBy(e.target.value)}
                        placeholder="Referred by"
                        className="h-9 text-xs"
                    />
                    <Button size="sm" variant="outline" className="h-9 shrink-0" onClick={async () => {
                        const id = lead?.id || (lead as any)?._id
                        const res = await api.put(`/leads/${id}`, { referredBy })
                        onUpdate(mapLead(res.data))
                        toast({ description: 'Referral saved' })
                    }}>Save</Button>
                </div>
                {sequences.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {sequences.slice(0, 4).map((s: any) => (
                            <Button key={s._id} size="sm" variant="secondary" className="h-7 text-[10px]" onClick={async () => {
                                const id = lead?.id || (lead as any)?._id
                                await api.post(`/sales-automation/sequences/${s._id}/enroll/${id}`)
                                toast({ description: `Enrolled in ${s.name}` })
                            }}>Enroll: {s.name}</Button>
                        ))}
                    </div>
                )}
            </div>

            {timeline && timeline.filter((item) => item.kind !== 'call').length > 0 ? (
                <div className="space-y-2 pt-4 border-t">
                    <h4 className="font-bold text-sm">Activity timeline</h4>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                        {timeline.filter((item) => item.kind !== 'call').slice(0, 12).map((item, idx) => (
                            <div key={idx} className="text-[11px] p-2 rounded-lg border bg-muted/20 flex justify-between gap-2">
                                <span className="truncate">
                                    <Badge variant="outline" className="text-[9px] mr-1">{item.kind}</Badge>
                                    {item.content}
                                </span>
                                <span className="text-muted-foreground shrink-0">{item.at ? format(new Date(item.at), 'MMM d, h:mm a') : ''}</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}

            {/* Next Follow-up Quick Setter */}
            <div className="space-y-4 pt-4 border-t">
                <h4 className="font-bold text-sm flex items-center gap-2">
                    <Bell className="h-4 w-4 text-primary" />
                    Scheduled Next Follow-up
                </h4>
                <div className="grid grid-cols-2 gap-4 items-end">
                    <div className="space-y-2">
                        <Label className="text-xs font-semibold">Follow-up Date & Time</Label>
                        <Input type="datetime-local" value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} className="h-9 rounded-lg text-xs font-semibold" />
                    </div>
                    <div className="space-y-2">
                        <Label className="text-xs font-semibold">Notification Tone</Label>
                        <Select value={reminderTone} onValueChange={setReminderTone}>
                            <SelectTrigger className="h-9 rounded-lg text-xs font-semibold">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="default" className="text-xs font-semibold">Standard Ring</SelectItem>
                                <SelectItem value="urgent" className="text-xs font-semibold">Urgent Siren</SelectItem>
                                <SelectItem value="gentle" className="text-xs font-semibold">Gentle Chime</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <label className="flex items-start gap-2 cursor-pointer">
                    <Checkbox
                        checked={sendReminderToApp}
                        onCheckedChange={(v) => setSendReminderToApp(v === true)}
                        className="mt-0.5"
                    />
                    <span className="text-xs">
                        <span className="font-semibold flex items-center gap-1">
                            <Smartphone className="h-3.5 w-3.5" />
                            Send to Call Metrics app
                        </span>
                        <span className="text-muted-foreground block mt-0.5">
                            Requires <code className="text-[10px]">CALL_METRICS_API_URL</code> on the CRM server.
                        </span>
                    </span>
                </label>
                <div className="flex justify-end">
                    <Button size="sm" onClick={handleSetReminder} variant="outline" className="h-8 font-semibold text-xs rounded-lg">
                        Set Next Date
                    </Button>
                </div>
            </div>

            {/* Follow-up Timeline */}
            <div className="space-y-4 pt-4 border-t">
                <div className="flex items-center justify-between">
                    <h4 className="font-bold text-sm text-foreground uppercase tracking-wider">
                        Follow-up History & Timeline
                    </h4>
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">
                        {(lead.activities || []).length} Records
                    </span>
                </div>

                <div className="space-y-2.5 max-h-[300px] overflow-y-auto mb-4 pr-1 custom-scrollbar">
                    {lead.activities?.slice().reverse().map((activity: any, idx: number) => (
                        <ActivityItem key={activity._id || idx} activity={activity} />
                    ))}
                    {(!lead.activities || lead.activities.length === 0) && (
                        <p className="text-xs text-muted-foreground italic text-center py-6 border border-dashed rounded-xl">
                            No follow-up records logged yet. Use the "Log Follow-up" button above to record calls and outcomes.
                        </p>
                    )}
                </div>

                <div className="space-y-2.5 pt-2 border-t border-border/30">
                    <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Quick Note & Outcome</Label>
                        <Select value={newActivityOutcome} onValueChange={setNewActivityOutcome}>
                            <SelectTrigger className="h-7 text-[11px] font-semibold w-[160px] bg-background">
                                <SelectValue placeholder="Select outcome" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="Note Added">📝 Note Added</SelectItem>
                                <SelectItem value="Call Connected">📞 Call Connected</SelectItem>
                                <SelectItem value="Call Not Answered">📵 Call Not Answered</SelectItem>
                                <SelectItem value="Follow-up Required">⏰ Follow-up Required</SelectItem>
                                <SelectItem value="WhatsApp Sent">💬 WhatsApp Sent</SelectItem>
                                <SelectItem value="Email Sent">✉️ Email Sent</SelectItem>
                                <SelectItem value="Meeting Scheduled">📅 Meeting Scheduled</SelectItem>
                                <SelectItem value="Busy">⏳ Busy</SelectItem>
                                <SelectItem value="Interested">⭐ Interested</SelectItem>
                                <SelectItem value="Not Interested">❌ Not Interested</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <Textarea placeholder="Add a quick note or comment on this lead..." value={newActivityContent} onChange={(e) => setNewActivityContent(e.target.value)} className="min-h-[80px] text-xs rounded-xl" />
                    <div className="flex justify-end">
                        <Button size="sm" onClick={handleAddNote} disabled={!newActivityContent.trim() || savingNote} className="font-bold text-xs uppercase tracking-wider rounded-lg">
                            {savingNote && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                            {savingNote ? "Saving..." : "Save Note"}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    )
}

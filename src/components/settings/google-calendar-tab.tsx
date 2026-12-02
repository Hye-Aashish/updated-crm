import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
    Calendar, CheckCircle2, Copy, Check, Eye, EyeOff, ExternalLink,
    KeyRound, Loader2, Mail, RefreshCw, Save, Send, Unlink, Video, BellRing, AlertCircle, Users
} from 'lucide-react'
import api from '@/lib/api-client'
import { useToast } from '@/hooks/use-toast'

interface GoogleCalendarTabProps {
    data: any
    onSave: (payload: any) => Promise<void> | void
    saving: boolean
}

interface EmployeeRule {
    userId: string
    notifyAll: boolean
    categories: string[]
}

const ROUTING_CATEGORIES = [
    { key: 'meetings', label: 'Meetings' },
    { key: 'followups', label: 'Follow-ups' },
    { key: 'projects', label: 'Projects' },
    { key: 'tasks', label: 'Tasks' },
    { key: 'billing_assets', label: 'Billing / AMC' },
]

export function GoogleCalendarTab({ data, onSave, saving }: GoogleCalendarTabProps) {
    const { toast } = useToast()

    const [formData, setFormData] = useState({
        enabled: Boolean(data?.enabled),
        clientId: data?.clientId || '',
        clientSecret: data?.clientSecret || '',
        redirectUri: data?.redirectUri || '',
        calendarId: data?.calendarId || 'primary',
        autoCreateMeetLink: data?.autoCreateMeetLink !== false,
        syncFollowUps: data?.syncFollowUps !== false,
        syncSalesMeetings: data?.syncSalesMeetings !== false,
        syncProjects: data?.syncProjects !== false,
        syncTasks: data?.syncTasks !== false,
        syncBillingAndAssets: data?.syncBillingAndAssets !== false,
        sendStartAndEndAlerts: data?.sendStartAndEndAlerts !== false,
        sendEmailNotifications: data?.sendEmailNotifications !== false,
        sendRealtimeNotifications: data?.sendRealtimeNotifications !== false,
        notifyAdminEmailsText: Array.isArray(data?.notifyAdminEmails)
            ? data.notifyAdminEmails.join(', ')
            : '',
        notifyAllEmployeesWithEmail: Boolean(data?.notifyAllEmployeesWithEmail),
        employeeNotificationRules: (Array.isArray(data?.employeeNotificationRules)
            ? data.employeeNotificationRules
            : []) as EmployeeRule[],
    })

    const [employees, setEmployees] = useState<any[]>([])
    const [employeeFilter, setEmployeeFilter] = useState('')

    const [showSecret, setShowSecret] = useState(false)
    const [status, setStatus] = useState<any>(null)
    const [loadingStatus, setLoadingStatus] = useState(true)
    const [connectingScope, setConnectingScope] = useState<'workspace' | 'user' | null>(null)
    const [syncingAll, setSyncingAll] = useState(false)
    const [testing, setTesting] = useState(false)
    const [testEmail, setTestEmail] = useState('')
    const [copiedRedirect, setCopiedRedirect] = useState(false)

    useEffect(() => {
        if (data) {
            setFormData({
                enabled: Boolean(data.enabled),
                clientId: data.clientId || '',
                clientSecret: data.clientSecret || '',
                redirectUri: data.redirectUri || '',
                calendarId: data.calendarId || 'primary',
                autoCreateMeetLink: data.autoCreateMeetLink !== false,
                syncFollowUps: data.syncFollowUps !== false,
                syncSalesMeetings: data.syncSalesMeetings !== false,
                syncProjects: data.syncProjects !== false,
                syncTasks: data.syncTasks !== false,
                syncBillingAndAssets: data.syncBillingAndAssets !== false,
                sendStartAndEndAlerts: data.sendStartAndEndAlerts !== false,
                sendEmailNotifications: data.sendEmailNotifications !== false,
                sendRealtimeNotifications: data.sendRealtimeNotifications !== false,
                notifyAdminEmailsText: Array.isArray(data.notifyAdminEmails)
                    ? data.notifyAdminEmails.join(', ')
                    : '',
                notifyAllEmployeesWithEmail: Boolean(data.notifyAllEmployeesWithEmail),
                employeeNotificationRules: Array.isArray(data.employeeNotificationRules)
                    ? data.employeeNotificationRules
                    : [],
            })
        }
    }, [data])

    const loadStatus = useCallback(async () => {
        setLoadingStatus(true)
        try {
            const res = await api.get('/google-calendar/status')
            setStatus(res.data)
        } catch {
            // ignore
        } finally {
            setLoadingStatus(false)
        }
    }, [])

    useEffect(() => {
        loadStatus()
        api.get('/calendar/options')
            .then(r => {
                if (Array.isArray(r.data?.employees)) setEmployees(r.data.employees)
            })
            .catch(() => {
                api.get('/users').then(r => setEmployees((r.data || []).filter((u: any) => u.role !== 'client'))).catch(() => {})
            })
    }, [loadStatus])

    const toggleEmployeeAll = (userId: string, enableAll: boolean) => {
        setFormData((prev) => {
            const existing = prev.employeeNotificationRules.filter((r) => r.userId !== userId)
            if (!enableAll) {
                return { ...prev, employeeNotificationRules: existing }
            }
            return {
                ...prev,
                employeeNotificationRules: [
                    ...existing,
                    { userId, notifyAll: true, categories: ROUTING_CATEGORIES.map((c) => c.key) }
                ]
            }
        })
    }

    const toggleEmployeeCategory = (userId: string, catKey: string) => {
        setFormData((prev) => {
            const cur = prev.employeeNotificationRules.find((r) => r.userId === userId) || {
                userId,
                notifyAll: false,
                categories: []
            }
            const nextCats = cur.categories.includes(catKey)
                ? cur.categories.filter((c) => c !== catKey)
                : [...cur.categories, catKey]
            const nextAll = ROUTING_CATEGORIES.every((c) => nextCats.includes(c.key))
            const others = prev.employeeNotificationRules.filter((r) => r.userId !== userId)
            if (!nextAll && nextCats.length === 0) {
                return { ...prev, employeeNotificationRules: others }
            }
            return {
                ...prev,
                employeeNotificationRules: [...others, { userId, notifyAll: nextAll, categories: nextCats }]
            }
        })
    }

    const buildPayload = () => {
        const notifyAdminEmails = formData.notifyAdminEmailsText
            .split(/[\s,;]+/)
            .map((e: string) => e.trim().toLowerCase())
            .filter(Boolean)

        return {
            enabled: formData.enabled,
            clientId: formData.clientId.trim(),
            clientSecret: formData.clientSecret.trim(),
            redirectUri: formData.redirectUri.trim(),
            calendarId: formData.calendarId.trim() || 'primary',
            autoCreateMeetLink: formData.autoCreateMeetLink,
            syncFollowUps: formData.syncFollowUps,
            syncSalesMeetings: formData.syncSalesMeetings,
            syncProjects: formData.syncProjects,
            syncTasks: formData.syncTasks,
            syncBillingAndAssets: formData.syncBillingAndAssets,
            sendStartAndEndAlerts: formData.sendStartAndEndAlerts,
            sendEmailNotifications: formData.sendEmailNotifications,
            sendRealtimeNotifications: formData.sendRealtimeNotifications,
            notifyAdminEmails,
            notifyAllEmployeesWithEmail: formData.notifyAllEmployeesWithEmail,
            employeeNotificationRules: formData.employeeNotificationRules,
        }
    }

    const handleSaveConfig = async () => {
        await onSave(buildPayload())
        await loadStatus()
    }

    const handleConnect = async (scope: 'workspace' | 'user') => {
        setConnectingScope(scope)
        try {
            // Auto-save credentials if edited before redirecting to Google OAuth
            if (formData.clientId.trim()) {
                await onSave(buildPayload())
            }
            const res = await api.get(`/google-calendar/auth-url?scope=${scope}`)
            if (res.data?.url) {
                window.location.href = res.data.url
            }
        } catch (err: any) {
            toast({
                title: 'Google Connect Failed',
                description: err?.response?.data?.message || err.message,
                variant: 'destructive'
            })
            setConnectingScope(null)
        }
    }

    const handleDisconnect = async (scope: 'workspace' | 'user') => {
        try {
            await api.post('/google-calendar/disconnect', { scope })
            toast({ title: 'Disconnected', description: `Google Calendar (${scope}) disconnected.` })
            loadStatus()
        } catch (err: any) {
            toast({ title: 'Error', description: err?.response?.data?.message || err.message, variant: 'destructive' })
        }
    }

    const handleSyncAll = async () => {
        setSyncingAll(true)
        try {
            const res = await api.post('/google-calendar/sync-all')
            const d = res.data || {}
            if (d.lastError && !d.syncedCount) {
                toast({
                    title: 'Google Calendar Sync Failed',
                    description: d.lastError,
                    variant: 'destructive'
                })
            } else {
                toast({
                    title: d.lastError ? 'Partial Sync Completed' : 'Sync Complete',
                    description: `${d.syncedCount ?? 0} item(s) synced to Google Calendar.${d.lastError ? ` Error: ${d.lastError}` : ''}`,
                    variant: d.lastError ? 'destructive' : 'success'
                })
            }
            loadStatus()
        } catch (err: any) {
            toast({ title: 'Sync Failed', description: err?.response?.data?.message || err.message, variant: 'destructive' })
        } finally {
            setSyncingAll(false)
        }
    }

    const handleTestSync = async () => {
        setTesting(true)
        try {
            const res = await api.post('/google-calendar/test', { testEmail: testEmail.trim() || undefined })
            const d = res.data || {}
            if (d.googleSyncError && !d.googleSynced) {
                toast({
                    title: 'Google Calendar Sync Error',
                    description: d.googleSyncError,
                    variant: 'destructive'
                })
            } else {
                toast({
                    title: 'Test Triggered',
                    description: `Google Sync: ${d.googleSynced ? 'OK' : 'Not Connected'} · Emails Sent: ${d.emailResult?.count ?? 0} · Real-Time Alerts: ${d.realtimeCount ?? 0}`,
                    variant: d.googleSynced || d.emailResult?.sent ? 'success' : 'default'
                })
            }
            loadStatus()
        } catch (err: any) {
            toast({ title: 'Test Failed', description: err?.response?.data?.message || err.message, variant: 'destructive' })
        } finally {
            setTesting(false)
        }
    }

    const effectiveRedirectUri =
        formData.redirectUri.trim() ||
        status?.redirectUri ||
        `${window.location.origin.replace(/5173$/, '5000')}/api/google-calendar/callback`

    const copyRedirect = () => {
        navigator.clipboard.writeText(effectiveRedirectUri)
        setCopiedRedirect(true)
        setTimeout(() => setCopiedRedirect(false), 2000)
    }

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-600 to-emerald-500 flex items-center justify-center shadow-md">
                                <Calendar className="h-5 w-5 text-white" />
                            </div>
                            <div>
                                <CardTitle className="flex items-center gap-2 flex-wrap">
                                    Google Calendar Integration
                                    {status?.workspace?.connected ? (
                                        <Badge className="bg-emerald-600 text-white text-[10px]">Workspace Connected</Badge>
                                    ) : (status?.oauthConfigured || (formData.clientId.trim() && data?.hasClientSecret)) ? (
                                        <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300 bg-amber-500/10 text-[10px]">
                                            Keys Saved · Click Connect Below
                                        </Badge>
                                    ) : (
                                        <Badge variant="outline" className="text-[10px]">Not Connected</Badge>
                                    )}
                                </CardTitle>
                                <CardDescription>
                                    Har scheduled meeting, demo, ya follow-up ko Google Calendar se sync karein + real-time aur email alerts bhejein.
                                </CardDescription>
                            </div>
                        </div>
                    </div>
                </CardHeader>

                <CardContent className="space-y-6">
                    {(status?.workspace?.lastError || status?.personal?.lastError) && (() => {
                        const errText = String(status?.workspace?.lastError || status?.personal?.lastError || '')
                        const urlMatch = errText.match(/https:\/\/[^\s]+/)
                        const activationUrl = urlMatch ? urlMatch[0].replace(/[.,;)]+$/, '') : 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com'
                        return (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertTitle>Google Calendar API Sync Error</AlertTitle>
                                <AlertDescription className="text-xs break-words space-y-1">
                                    <p>{errText}</p>
                                    {errText.includes('calendar-json.googleapis.com') && (
                                        <a
                                            href={activationUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 underline font-semibold pt-1"
                                        >
                                            Enable Google Calendar API Now <ExternalLink className="h-3 w-3" />
                                        </a>
                                    )}
                                </AlertDescription>
                            </Alert>
                        )
                    })()}

                    {/* Quick Connection Status Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Workspace Master Calendar */}
                        <div className="rounded-xl border p-4 space-y-3 bg-muted/20">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h4 className="font-semibold text-sm">Workspace Master Calendar (Admin)</h4>
                                    <p className="text-xs text-muted-foreground">
                                        Poore CRM ki sabhi meetings & events is Google Calendar mein sync hongi.
                                    </p>
                                </div>
                                {status?.workspace?.connected ? (
                                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                                ) : (
                                    <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
                                )}
                            </div>
                            {loadingStatus ? (
                                <p className="text-xs text-muted-foreground">Checking connection...</p>
                            ) : status?.workspace?.connected ? (
                                <div className="space-y-2 text-xs">
                                    <p className="font-medium text-emerald-700 dark:text-emerald-400">
                                        Connected: {status.workspace.googleEmail || 'Google Account'}
                                    </p>
                                    {status.workspace.lastError && (
                                        <p className="text-rose-600">Last error: {status.workspace.lastError}</p>
                                    )}
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handleConnect('workspace')}
                                            disabled={connectingScope !== null}
                                        >
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reconnect
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="text-rose-600 hover:text-rose-700"
                                            onClick={() => handleDisconnect('workspace')}
                                        >
                                            <Unlink className="mr-1.5 h-3.5 w-3.5" /> Disconnect
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <Button
                                    size="sm"
                                    onClick={() => handleConnect('workspace')}
                                    disabled={connectingScope !== null || (!formData.clientId.trim() && !status?.oauthConfigured)}
                                >
                                    {connectingScope === 'workspace' ? (
                                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Calendar className="mr-2 h-3.5 w-3.5" />
                                    )}
                                    Connect Admin Google Calendar
                                </Button>
                            )}
                        </div>

                        {/* Personal User Calendar */}
                        <div className="rounded-xl border p-4 space-y-3 bg-muted/20">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h4 className="font-semibold text-sm">My Personal Google Calendar</h4>
                                    <p className="text-xs text-muted-foreground">
                                        Aapki apni scheduled meetings aapke personal Google Calendar par bhi sync hongi.
                                    </p>
                                </div>
                                {status?.personal?.connected ? (
                                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                                ) : (
                                    <Calendar className="h-5 w-5 text-muted-foreground shrink-0" />
                                )}
                            </div>
                            {loadingStatus ? (
                                <p className="text-xs text-muted-foreground">Checking connection...</p>
                            ) : status?.personal?.connected ? (
                                <div className="space-y-2 text-xs">
                                    <p className="font-medium text-emerald-700 dark:text-emerald-400">
                                        Connected: {status.personal.googleEmail || 'Google Account'}
                                    </p>
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handleConnect('user')}
                                            disabled={connectingScope !== null}
                                        >
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reconnect
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="text-rose-600 hover:text-rose-700"
                                            onClick={() => handleDisconnect('user')}
                                        >
                                            <Unlink className="mr-1.5 h-3.5 w-3.5" /> Disconnect
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleConnect('user')}
                                    disabled={connectingScope !== null || (!formData.clientId.trim() && !status?.oauthConfigured)}
                                >
                                    {connectingScope === 'user' ? (
                                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Calendar className="mr-2 h-3.5 w-3.5" />
                                    )}
                                    Connect My Calendar
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Google Cloud Setup Instructions + Copyable Redirect URI */}
                    <Alert>
                        <KeyRound className="h-4 w-4" />
                        <AlertTitle>Google Cloud Console Setup (One-Time)</AlertTitle>
                        <AlertDescription className="text-xs space-y-2 mt-1">
                            <p>
                                1.{' '}
                                <a
                                    href="https://console.cloud.google.com/apis/credentials"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary underline inline-flex items-center gap-1"
                                >
                                    Google Cloud Console <ExternalLink className="h-3 w-3" />
                                </a>{' '}
                                mein <strong>Google Calendar API</strong> enable karein aur <strong>OAuth 2.0 Client ID (Web application)</strong> banayein.
                            </p>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <span className="font-semibold">Authorized Redirect URI:</span>
                                <code className="px-2 py-1 rounded bg-muted text-[11px] font-mono break-all">
                                    {effectiveRedirectUri}
                                </code>
                                <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={copyRedirect}>
                                    {copiedRedirect ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                                </Button>
                            </div>
                        </AlertDescription>
                    </Alert>

                    {/* OAuth Credentials Form */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="gc-clientId">Google OAuth Client ID</Label>
                            <Input
                                id="gc-clientId"
                                value={formData.clientId}
                                onChange={(e) => setFormData({ ...formData, clientId: e.target.value })}
                                placeholder="1234567890-xxxx.apps.googleusercontent.com"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="gc-clientSecret">Google OAuth Client Secret</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="gc-clientSecret"
                                    type={showSecret ? 'text' : 'password'}
                                    value={formData.clientSecret}
                                    onChange={(e) => setFormData({ ...formData, clientSecret: e.target.value })}
                                    placeholder="GOCSPX-..."
                                />
                                <Button type="button" variant="outline" size="icon" onClick={() => setShowSecret(!showSecret)}>
                                    {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </Button>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="gc-redirectUri">Custom Redirect URI (Optional)</Label>
                            <Input
                                id="gc-redirectUri"
                                value={formData.redirectUri}
                                onChange={(e) => setFormData({ ...formData, redirectUri: e.target.value })}
                                placeholder={effectiveRedirectUri}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="gc-adminEmails">Admin Email(s) for Every Meeting Notification</Label>
                            <Input
                                id="gc-adminEmails"
                                value={formData.notifyAdminEmailsText}
                                onChange={(e) => setFormData({ ...formData, notifyAdminEmailsText: e.target.value })}
                                placeholder="admin@nexprism.com, founder@nexprism.com"
                            />
                            <p className="text-[11px] text-muted-foreground">
                                Comma-separated emails — har meeting/event schedule hone par in par bhi email notification jayega.
                            </p>
                        </div>
                    </div>

                    {/* Behavior Toggles */}
                    <div className="space-y-3 rounded-xl border p-4">
                        <h4 className="text-sm font-semibold">Sync & Notification Preferences</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <Video className="h-4 w-4 text-blue-600" /> Auto-create Google Meet Link
                                </span>
                                <Switch
                                    checked={formData.autoCreateMeetLink}
                                    onCheckedChange={(v) => setFormData({ ...formData, autoCreateMeetLink: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <Mail className="h-4 w-4 text-emerald-600" /> Send Email Invites (.ics)
                                </span>
                                <Switch
                                    checked={formData.sendEmailNotifications}
                                    onCheckedChange={(v) => setFormData({ ...formData, sendEmailNotifications: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <BellRing className="h-4 w-4 text-amber-600" /> Real-Time In-App Alerts
                                </span>
                                <Switch
                                    checked={formData.sendRealtimeNotifications}
                                    onCheckedChange={(v) => setFormData({ ...formData, sendRealtimeNotifications: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <Calendar className="h-4 w-4 text-purple-600" /> Sync Lead Follow-ups & Sales Meetings
                                </span>
                                <Switch
                                    checked={formData.syncFollowUps && formData.syncSalesMeetings}
                                    onCheckedChange={(v) =>
                                        setFormData({ ...formData, syncFollowUps: v, syncSalesMeetings: v })
                                    }
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <Calendar className="h-4 w-4 text-indigo-600" /> Sync Projects (Start, End & Milestones)
                                </span>
                                <Switch
                                    checked={formData.syncProjects}
                                    onCheckedChange={(v) => setFormData({ ...formData, syncProjects: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <CheckCircle2 className="h-4 w-4 text-teal-600" /> Sync Tasks & Checkpoints
                                </span>
                                <Switch
                                    checked={formData.syncTasks}
                                    onCheckedChange={(v) => setFormData({ ...formData, syncTasks: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <RefreshCw className="h-4 w-4 text-cyan-600" /> Sync AMC, Domains, Hosting & Invoices
                                </span>
                                <Switch
                                    checked={formData.syncBillingAndAssets}
                                    onCheckedChange={(v) => setFormData({ ...formData, syncBillingAndAssets: v })}
                                />
                            </label>

                            <label className="flex items-center justify-between gap-3 text-xs">
                                <span className="flex items-center gap-2 font-medium">
                                    <BellRing className="h-4 w-4 text-rose-600" /> Send Start & End Alerts (All Participants)
                                </span>
                                <Switch
                                    checked={formData.sendStartAndEndAlerts}
                                    onCheckedChange={(v) => setFormData({ ...formData, sendStartAndEndAlerts: v })}
                                />
                            </label>
                        </div>
                    </div>

                    {/* Employee Notification Routing (Admin control: who gets notified for what) */}
                    <div className="space-y-4 rounded-xl border p-4 bg-muted/10">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h4 className="text-sm font-semibold flex items-center gap-2">
                                    <Users className="h-4 w-4 text-primary" />
                                    Employee Notification Routing (Kis-Kis Ko Kis Chiz Ka Notification Jaye)
                                </h4>
                                <p className="text-xs text-muted-foreground">
                                    Select karein kin employees ko CRM events (Meetings, Follow-ups, Projects, Tasks, Billing/AMC) ke Email + Google Calendar + Real-time alerts milne chahiye.
                                </p>
                            </div>
                            <label className="flex items-center gap-2.5 text-xs font-semibold bg-background border rounded-lg px-3 py-2 shrink-0 cursor-pointer">
                                <Switch
                                    checked={formData.notifyAllEmployeesWithEmail}
                                    onCheckedChange={(v) => setFormData({ ...formData, notifyAllEmployeesWithEmail: v })}
                                />
                                <span>Jinki Email ID hai, sabko Har Chiz ka Notification</span>
                            </label>
                        </div>

                        {!formData.notifyAllEmployeesWithEmail && (
                            <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <Input
                                        value={employeeFilter}
                                        onChange={(e) => setEmployeeFilter(e.target.value)}
                                        placeholder="Search employee name or email..."
                                        className="h-8 text-xs sm:max-w-xs bg-background"
                                    />
                                    <div className="flex gap-2">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 text-[11px]"
                                            onClick={() => {
                                                const allWithEmail = employees
                                                    .filter((e) => Boolean(e.email))
                                                    .map((e) => ({
                                                        userId: e._id || e.id,
                                                        notifyAll: true,
                                                        categories: ROUTING_CATEGORIES.map((c) => c.key)
                                                    }))
                                                setFormData((p) => ({ ...p, employeeNotificationRules: allWithEmail }))
                                            }}
                                        >
                                            Select All with Email
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-[11px]"
                                            onClick={() => setFormData((p) => ({ ...p, employeeNotificationRules: [] }))}
                                        >
                                            Clear
                                        </Button>
                                    </div>
                                </div>

                                <div className="overflow-x-auto rounded-lg border bg-background">
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr className="border-b bg-muted/40 text-left text-[11px] font-semibold text-muted-foreground">
                                                <th className="py-2 px-3">Employee & Email ID</th>
                                                <th className="py-2 px-2 text-center">Har Chiz</th>
                                                {ROUTING_CATEGORIES.map((cat) => (
                                                    <th key={cat.key} className="py-2 px-2 text-center whitespace-nowrap">{cat.label}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {employees
                                                .filter((u) => {
                                                    const q = employeeFilter.trim().toLowerCase()
                                                    if (!q) return true
                                                    return (
                                                        String(u.name || '').toLowerCase().includes(q) ||
                                                        String(u.email || '').toLowerCase().includes(q) ||
                                                        String(u.role || '').toLowerCase().includes(q)
                                                    )
                                                })
                                                .map((u) => {
                                                    const uid = u._id || u.id
                                                    const rule = formData.employeeNotificationRules.find((r) => r.userId === uid)
                                                    const isAll = Boolean(rule?.notifyAll)
                                                    return (
                                                        <tr key={uid} className="border-b last:border-0 hover:bg-muted/20">
                                                            <td className="py-2 px-3">
                                                                <div className="font-semibold text-foreground">{u.name} <span className="text-[10px] text-muted-foreground font-normal">({u.role})</span></div>
                                                                <div className="text-[11px] text-muted-foreground">{u.email || 'No email saved'}</div>
                                                            </td>
                                                            <td className="py-2 px-2 text-center">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isAll}
                                                                    onChange={(e) => toggleEmployeeAll(uid, e.target.checked)}
                                                                    className="rounded cursor-pointer"
                                                                />
                                                            </td>
                                                            {ROUTING_CATEGORIES.map((cat) => {
                                                                const checked = isAll || Boolean(rule?.categories?.includes(cat.key))
                                                                return (
                                                                    <td key={cat.key} className="py-2 px-2 text-center">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={checked}
                                                                            onChange={() => toggleEmployeeCategory(uid, cat.key)}
                                                                            className="rounded cursor-pointer"
                                                                        />
                                                                    </td>
                                                                )
                                                            })}
                                                        </tr>
                                                    )
                                                })}
                                            {employees.length === 0 && (
                                                <tr>
                                                    <td colSpan={7} className="py-4 text-center text-muted-foreground">
                                                        No employees found.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Save & Sync Actions */}
                    <div className="flex flex-wrap items-center gap-3">
                        <Button onClick={handleSaveConfig} disabled={saving}>
                            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                            {saving ? 'Saving...' : 'Save Google Calendar Settings'}
                        </Button>

                        <Button variant="outline" onClick={handleSyncAll} disabled={syncingAll}>
                            {syncingAll ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                            Sync Upcoming CRM Events
                        </Button>
                    </div>

                    {/* Test Sync & Notification */}
                    <div className="flex flex-col sm:flex-row gap-2 pt-4 border-t">
                        <Input
                            value={testEmail}
                            onChange={(e) => setTestEmail(e.target.value)}
                            placeholder="Optional test guest email (e.g. colleague@gmail.com)"
                            className="sm:max-w-xs"
                        />
                        <Button variant="secondary" onClick={handleTestSync} disabled={testing}>
                            {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                            Test Calendar Sync + Email + Real-Time Alert
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}

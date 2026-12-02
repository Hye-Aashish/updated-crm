import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import {
    Building2, Users, CreditCard, FolderKanban, Bell, MessageSquare,
    Upload, Save, Plus, Trash2, Edit, Eye, EyeOff, Shield, Mail, CheckCircle, AlertCircle, Loader2,
    Layout, GripVertical, ChevronUp, ChevronDown, Brain, Sparkles, ExternalLink, KeyRound,
    Clock, Coffee, Copy, Check, Send, Smartphone, QrCode, RefreshCw, Unlink, Wifi, WifiOff, Calendar
} from 'lucide-react'
import { GoogleCalendarTab } from '@/components/settings/google-calendar-tab'
import { Badge } from '@/components/ui/badge'
import api from '@/lib/api-client'
import { useToast } from '@/hooks/use-toast'
import {
    Dialog, DialogContent, DialogDescription, DialogFooter,
    DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Switch } from "@/components/ui/switch"
import { useAppStore } from '@/store'
import { EmployeeSettingsPage } from '../employee-settings'
import { formatCurrency } from '@/lib/utils'

import { appConfirm } from '@/lib/app-dialog'

function hexToHSL(hex: string) {
    let result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!result) return null;
    let r = parseInt(result[1], 16);
    let g = parseInt(result[2], 16);
    let b = parseInt(result[3], 16);
    r /= 255; g /= 255; b /= 255;
    let max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
        let d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return `${(h * 360).toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

type SettingsTab = 'company' | 'users' | 'roles' | 'billing' | 'templates' | 'project-settings' | 'notifications' | 'email' | 'whatsapp' | 'google-calendar' | 'dashboard-builder' | 'ai-config' | 'attendance'

export function SettingsPage() {
    const { currentUser, setSettings: setGlobalSettings } = useAppStore()

    if (currentUser && currentUser.role !== 'owner' && currentUser.role !== 'admin') {
        return <EmployeeSettingsPage />
    }

    const [activeTab, setActiveTab] = useState<SettingsTab>('company')
    const [settings, setSettings] = useState<any>(null)
    const { toast } = useToast()

    useEffect(() => {
        fetchSettings()
    }, [])

    const fetchSettings = async () => {
        try {
            const res = await api.get('/settings')
            setSettings(res.data)
            setGlobalSettings(res.data)
        } catch (error) {
            console.error("Failed to fetch settings", error)
        }
    }

    const [saving, setSaving] = useState(false)

    const updateSettings = async (section: string, data: any) => {
        if (saving) return
        setSaving(true)
        try {
            const res = await api.put('/settings', { [section]: data })
            setSettings(res.data)
            setGlobalSettings(res.data)
            toast({
                title: 'SETTINGS UPDATED',
                description: "Configuration saved successfully.",
                variant: 'success'
            })
        } catch (error: any) {
            console.error("Failed to update settings", error)
            const msg = error.response?.data?.message || error.message || "Failed to save settings";
            toast({
                title: 'SETTINGS ERROR',
                description: msg,
                variant: "destructive"
            })
        } finally {
            setSaving(false)
        }
    }

    const tabs = [
        { id: 'company' as SettingsTab, label: 'Company Profile', icon: Building2 },
        { id: 'attendance' as SettingsTab, label: 'Attendance & Shifts', icon: Clock },
        { id: 'users' as SettingsTab, label: 'Users', icon: Users },
        { id: 'roles' as SettingsTab, label: 'Roles & Permissions', icon: Shield },
        { id: 'billing' as SettingsTab, label: 'Billing & Payments', icon: CreditCard },
        { id: 'dashboard-builder' as SettingsTab, label: 'Dashboard Builder', icon: Layout },
        { id: 'notifications' as SettingsTab, label: 'Notifications', icon: Bell },
        { id: 'email' as SettingsTab, label: 'SMTP Settings', icon: Mail },
        { id: 'whatsapp' as SettingsTab, label: 'WhatsApp API', icon: MessageSquare },
        { id: 'google-calendar' as SettingsTab, label: 'Google Calendar', icon: Calendar },
        { id: 'ai-config' as SettingsTab, label: 'AI Configuration', icon: Brain },
    ]

    return (
        <div className="space-y-6">
            <div className="space-y-1">
                <h1 className="text-xl sm:text-3xl font-bold tracking-tight">Settings</h1>
                <p className="text-xs sm:text-base text-muted-foreground">Manage your CRM configuration and preferences</p>
            </div>

            <div className="flex flex-col md:flex-row gap-6">
                {/* Sidebar Tabs */}
                <div className="w-full md:w-64 flex-shrink-0">
                    <Card>
                        <CardContent className="p-2">
                            <nav className="flex md:flex-col gap-1 overflow-x-auto md:overflow-x-visible pb-2 md:pb-0 no-scrollbar">
                                {tabs.map((tab) => {
                                    return (
                                        <button
                                            key={tab.id}
                                            onClick={() => setActiveTab(tab.id)}
                                            className={`flex-shrink-0 flex items-center gap-2 sm:gap-3 px-3 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors ${activeTab === tab.id
                                                ? 'bg-primary text-primary-foreground shadow-sm'
                                                : 'hover:bg-muted text-muted-foreground'
                                                }`}
                                        >
                                            <tab.icon className="h-4 w-4" />
                                            <span className="whitespace-nowrap">{tab.label}</span>
                                        </button>
                                    )
                                })}
                            </nav>
                        </CardContent>
                    </Card>
                </div>

                {/* Content Area */}
                <div className="flex-1">
                    {!settings && activeTab !== 'users' ? (
                        <div className="flex h-full items-center justify-center text-muted-foreground animate-pulse">Loading settings...</div>
                    ) : (
                        <>
                            {activeTab === 'company' && <CompanyProfileTab data={settings?.companyProfile} onSave={(d: any) => updateSettings('companyProfile', d)} saving={saving} />}
                            {activeTab === 'attendance' && <AttendanceSettingsTab data={settings?.attendance} onSave={(d: any) => updateSettings('attendance', d)} saving={saving} />}
                            {activeTab === 'users' && <UsersRolesTab />}
                            {activeTab === 'roles' && <RolesPermissionsTab data={settings?.roles} onSave={(d: any) => updateSettings('roles', d)} saving={saving} />}
                            {activeTab === 'billing' && <BillingTab data={settings?.billing} onSave={(d: any) => updateSettings('billing', d)} saving={saving} />}
                            {activeTab === 'dashboard-builder' && <DashboardBuilderTab data={settings?.dashboardLayouts} availableRoles={settings?.roles} onSave={(d: any) => updateSettings('dashboardLayouts', d)} saving={saving} />}
                            {activeTab === 'notifications' && <NotificationsTab data={settings?.notifications} onSave={(d: any) => updateSettings('notifications', d)} saving={saving} />}
                            {activeTab === 'email' && <EmailSettingsTab data={settings?.emailSettings} onSave={(d: any) => updateSettings('emailSettings', d)} saving={saving} />}
                            {activeTab === 'whatsapp' && <WhatsAppSettingsTab data={settings?.whatsappSettings} onSave={(d: any) => updateSettings('whatsappSettings', d)} saving={saving} />}
                            {activeTab === 'google-calendar' && <GoogleCalendarTab data={settings?.googleCalendar} onSave={(d: any) => updateSettings('googleCalendar', d)} saving={saving} />}
                            {activeTab === 'ai-config' && <AIConfigTab data={settings?.apiKeys} onSave={(d: any) => updateSettings('apiKeys', d)} saving={saving} />}
                        </>
                    )}
                </div>
            </div>
        </div>
    )
}

function CompanyProfileTab({ data, onSave, saving }: any) {
    const [formData, setFormData] = useState(data || {})
    const fileInputRef = useRef<HTMLInputElement>(null)
    const iconInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => { setFormData(data || {}) }, [data])

    const handleChange = (e: any) => {
        const { id, value } = e.target
        setFormData((prev: any) => ({ ...prev, [id]: value }))

        if (id === 'themeColor') {
            const hsl = hexToHSL(value)
            if (hsl) document.documentElement.style.setProperty('--primary', hsl)
        }
    }

    const handleFileChange = (e: any) => {
        const file = e.target.files?.[0]
        if (file) {
            const reader = new FileReader()
            reader.onloadend = () => {
                setFormData({ ...formData, logo: reader.result })
            }
            reader.readAsDataURL(file)
        }
    }

    const handleIconChange = (e: any) => {
        const file = e.target.files?.[0]
        if (file) {
            const reader = new FileReader()
            reader.onloadend = () => {
                setFormData({ ...formData, icon: reader.result })
            }
            reader.readAsDataURL(file)
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Company Profile</CardTitle>
                <CardDescription>Basic information about your company</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="name">Company Name *</Label>
                        <Input id="name" value={formData.name || ''} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="subtitle">Company Subtitle (Displays on Invoices)</Label>
                        <Input id="subtitle" value={formData.subtitle || ''} onChange={handleChange} placeholder="Professional Services" />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="website">Website</Label>
                        <Input id="website" value={formData.website || ''} onChange={handleChange} placeholder="https://" />
                    </div>
                </div>

                <div className="space-y-2">
                    <Label>Company Logo</Label>
                    <div className="flex items-center gap-4">
                        <div className="h-20 w-20 rounded-lg border-2 border-dashed flex items-center justify-center bg-muted overflow-hidden relative">
                            {formData.logo ? (
                                <img src={formData.logo} alt="Logo" className="w-full h-full object-contain" />
                            ) : (
                                <Upload className="h-6 w-6 text-muted-foreground" />
                            )}
                        </div>
                        <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileChange} />
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                                {formData.logo ? 'Change Logo' : 'Upload Logo'}
                            </Button>
                            {formData.logo && (
                                <Button variant="destructive" size="icon" onClick={() => setFormData({ ...formData, logo: "" })}>
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                    </div>
                </div>

                <div className="space-y-2">
                    <Label>Company Icon (Collapsed Sidebar)</Label>
                    <div className="flex items-center gap-4">
                        <div className="h-12 w-12 rounded-lg border-2 border-dashed flex items-center justify-center bg-muted overflow-hidden relative">
                            {formData.icon ? (
                                <img src={formData.icon} alt="Icon" className="w-full h-full object-contain" />
                            ) : (
                                <Upload className="h-4 w-4 text-muted-foreground" />
                            )}
                        </div>
                        <input type="file" ref={iconInputRef} className="hidden" accept="image/*" onChange={handleIconChange} />
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => iconInputRef.current?.click()}>
                                {formData.icon ? 'Change Icon' : 'Upload Icon'}
                            </Button>
                            {formData.icon && (
                                <Button variant="destructive" size="sm" onClick={() => setFormData({ ...formData, icon: "" })}>
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                    </div>
                </div>

                <div className="space-y-2">
                    <Label htmlFor="themeColor">Theme Color (Primary)</Label>
                    <div className="flex gap-2">
                        <Input id="themeColor" type="color" value={formData.themeColor || '#0f172a'} onChange={handleChange} className="w-20 h-10 p-1 cursor-pointer" />
                        <Input
                            value={formData.themeColor || '#0f172a'}
                            onChange={(e) => {
                                const val = e.target.value
                                setFormData({ ...formData, themeColor: val })
                                const hsl = hexToHSL(val)
                                if (hsl) document.documentElement.style.setProperty('--primary', hsl)
                            }}
                            placeholder="#0f172a"
                            className="flex-1"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="logoWidth">Logo Width (e.g. 150px, auto)</Label>
                        <Input id="logoWidth" value={formData.logoWidth || 'auto'} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="logoHeight">Logo Height (e.g. 32px)</Label>
                        <Input id="logoHeight" value={formData.logoHeight || '32px'} onChange={handleChange} />
                    </div>
                </div>

                <div className="space-y-2">
                    <Label htmlFor="address">Address</Label>
                    <Input id="address" value={formData.address || ''} onChange={handleChange} />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="phone">Phone</Label>
                        <Input id="phone" value={formData.phone || ''} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="email">Email</Label>
                        <Input id="email" type="email" value={formData.email || ''} onChange={handleChange} />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="gst">GST Number</Label>
                        <Input id="gst" value={formData.gst || ''} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="pan">PAN (Optional)</Label>
                        <Input id="pan" value={formData.pan || ''} onChange={handleChange} />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="currency">Default Currency</Label>
                        <select id="currency" value={formData.currency || 'INR'} onChange={handleChange} className="w-full h-10 px-3 rounded-md border border-input bg-background">
                            <option value="USD">USD - US Dollar ($)</option>
                            <option value="EUR">EUR - Euro (€)</option>
                            <option value="GBP">GBP - Pound Sterling (£)</option>
                            <option value="INR">INR - Indian Rupee (₹)</option>
                            <option value="CAD">CAD - Canadian Dollar (C$)</option>
                            <option value="AUD">AUD - Australian Dollar (A$)</option>
                            <option value="JPY">JPY - Japanese Yen (¥)</option>
                            <option value="CHF">CHF - Swiss Franc (CHF)</option>
                            <option value="CNY">CNY - Chinese Yuan (¥)</option>
                            <option value="AED">AED - UAE Dirham (AED)</option>
                            <option value="SAR">SAR - Saudi Riyal (SAR)</option>
                            <option value="SGD">SGD - Singapore Dollar (S$)</option>
                            <option value="NZD">NZD - New Zealand Dollar (NZ$)</option>
                        </select>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="timezone">Timezone</Label>
                        <select id="timezone" value={formData.timezone || 'Asia/Kolkata'} onChange={handleChange} className="w-full h-10 px-3 rounded-md border border-input bg-background">
                            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                            <option value="America/New_York">America/New_York (EST)</option>
                            <option value="Europe/London">Europe/London (GMT)</option>
                        </select>
                    </div>
                </div>

                <Button className="w-full" onClick={() => onSave(formData)} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? 'Saving...' : 'Save Company Profile'}
                </Button>
            </CardContent>
        </Card>
    )
}

function UsersRolesTab() {
    const [users, setUsers] = useState<any[]>([])
    const [isOpen, setIsOpen] = useState(false)
    const [editingUser, setEditingUser] = useState<any>(null)
    const [availableRoles, setAvailableRoles] = useState<any[]>([])
    const [clients, setClients] = useState<any[]>([])
    const [formData, setFormData] = useState({
        name: '', email: '', password: '', role: 'employee', designation: '', salary: '', clientId: ''
    })
    const { toast } = useToast()

    useEffect(() => {
        fetchUsers()
        fetchRoles()
        fetchClients()
    }, [])

    const fetchClients = async () => {
        try {
            const res = await api.get('/clients')
            setClients(res.data)
        } catch (error) {
            console.error("Failed to fetch clients", error)
        }
    }

    const fetchRoles = async () => {
        try {
            const res = await api.get('/settings')
            if (res.data.roles) setAvailableRoles(res.data.roles)
        } catch (error) {
            console.error("Failed to fetch roles", error)
        }
    }

    const fetchUsers = async () => {
        try {
            const res = await api.get('/users')
            setUsers(res.data)
        } catch (error) {
            console.error("Failed to fetch users", error)
        }
    }

    const openAdd = () => {
        setEditingUser(null)
        setFormData({ name: '', email: '', password: '', role: 'employee', designation: '', salary: '', clientId: '' })
        setIsOpen(true)
    }

    const openEdit = (user: any) => {
        setEditingUser(user)
        setFormData({
            name: user.name,
            email: user.email,
            password: '',
            role: user.role || 'employee',
            designation: user.designation || '',
            salary: user.salary || '',
            clientId: user.clientId || ''
        })
        setIsOpen(true)
    }

    const handleSave = async () => {
        try {
            if (!formData.name || !formData.email) {
                toast({ description: "Name and Email are required", variant: "destructive" })
                return
            }

            if (editingUser) {
                await api.put(`/users/${editingUser._id}`, formData)
                toast({ description: "User updated successfully" })
            } else {
                if (!formData.password) {
                    toast({ description: "Password is required for new users", variant: "destructive" })
                    return
                }
                await api.post('/users', formData)
                toast({ description: "User added successfully" })
            }
            setIsOpen(false)
            fetchUsers()
        } catch (error: any) {
            console.error("Save error", error)
            toast({ description: error.response?.data?.message || "Failed to save user", variant: "destructive" })
        }
    }

    const handleDelete = async (id: string, name: string) => {
        if (!await appConfirm(`Are you sure you want to delete ${name}?`)) return;
        try {
            await api.delete(`/users/${id}`)
            fetchUsers()
            toast({ description: "User deleted" })
        } catch (error) {
            console.error("Delete error", error)
        }
    }

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Users Management</CardTitle>
                    <CardDescription>Add, edit, and manage team members and roles</CardDescription>
                </div>
                <Button onClick={openAdd}>
                    <Plus className="mr-2 h-4 w-4" />
                    Add User
                </Button>
            </CardHeader>
            <CardContent>
                <div className="space-y-3">
                    {users.map((user) => (
                        <div key={user._id} className="flex items-center justify-between p-3 rounded-lg border hover:bg-muted/50 transition-colors">
                            <div className="flex items-center gap-4">
                                <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold">
                                    {user.name.charAt(0)}
                                </div>
                                <div>
                                    <div className="font-medium">{user.name}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {user.email} • <span className="capitalize">{user.role}</span>
                                        {user.salary && <span className="ml-2 text-emerald-600 font-bold">• {formatCurrency(Number(user.salary))}</span>}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button variant="ghost" size="icon" onClick={() => openEdit(user)}>
                                    <Edit className="h-4 w-4" />
                                </Button>
                                <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => handleDelete(user._id, user.name)}>
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>
                    ))}
                    {users.length === 0 && <div className="text-center py-8 text-muted-foreground">No users found. Click 'Add User' to start.</div>}
                </div>

                <Dialog open={isOpen} onOpenChange={setIsOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>{editingUser ? 'Edit User' : 'Add New User'}</DialogTitle>
                            <DialogDescription>
                                {editingUser ? 'Update user details and roles.' : 'Create a new user account.'}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                            <div className="space-y-2">
                                <Label>Full Name</Label>
                                <Input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                            </div>
                            <div className="space-y-2">
                                <Label>Email</Label>
                                <Input value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                            </div>
                            <div className="space-y-2">
                                <Label>{editingUser ? 'New Password (Optional)' : 'Password'}</Label>
                                <Input type="password" value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} />
                            </div>
                            {formData.role !== 'client' && (
                                <>
                                    <div className="space-y-2">
                                        <Label>Designation</Label>
                                        <Input value={formData.designation} onChange={(e) => setFormData({ ...formData, designation: e.target.value })} placeholder="e.g. Senior Developer" />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Monthly Salary (INR)</Label>
                                        <Input type="number" value={formData.salary} onChange={(e) => setFormData({ ...formData, salary: e.target.value })} placeholder="e.g. 25000" />
                                    </div>
                                </>
                            )}
                            <div className="space-y-2">
                                <Label>Role</Label>
                                <Select value={formData.role} onValueChange={(val) => setFormData({ ...formData, role: val })}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Select role" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {availableRoles.length > 0 ? availableRoles.map((role: any) => (
                                            <SelectItem key={role.name} value={role.name}>{role.label || role.name}</SelectItem>
                                        )) : (
                                            <>
                                                <SelectItem value="owner">Owner</SelectItem>
                                                <SelectItem value="admin">Admin</SelectItem>
                                                <SelectItem value="employee">Employee</SelectItem>
                                            </>
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>

                            {formData.role === 'client' && (
                                <div className="space-y-2 animate-in slide-in-from-top-2 duration-300">
                                    <Label className="text-primary font-bold">Link to Client Project/Account</Label>
                                    <Select value={formData.clientId} onValueChange={(val) => setFormData({ ...formData, clientId: val })}>
                                        <SelectTrigger className="border-primary/50">
                                            <SelectValue placeholder="Select which client this login belongs to" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {clients.map((c: any) => (
                                                <SelectItem key={c._id} value={c._id}>{c.name} ({c.company || 'Individual'})</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <p className="text-[10px] text-muted-foreground">This user will only see data (projects, invoices, tasks) associated with this client.</p>
                                </div>
                            )}
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setIsOpen(false)}>Cancel</Button>
                            <Button onClick={handleSave}>Save User</Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </CardContent>
        </Card>
    )
}

function BillingTab({ data, onSave, saving }: any) {
    const [formData, setFormData] = useState(data || {})
    const [showKey, setShowKey] = useState(false)

    useEffect(() => { setFormData(data || {}) }, [data])

    const handleChange = (e: any) => {
        setFormData({ ...formData, [e.target.id]: e.target.value })
    }

    const fileInputRef = useRef<HTMLInputElement>(null)

    const handleFileChange = (e: any) => {
        const file = e.target.files?.[0]
        if (file) {
            const reader = new FileReader()
            reader.onloadend = () => {
                setFormData({ ...formData, invoiceLogo: reader.result })
            }
            reader.readAsDataURL(file)
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Billing & Payment Settings</CardTitle>
                <CardDescription>Configure payment gateways and invoice details</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="space-y-4">
                    <h3 className="font-semibold">Razorpay Integration</h3>
                    <div className="space-y-2">
                        <Label htmlFor="razorpayKey">API Key</Label>
                        <div className="flex gap-2">
                            <Input id="razorpayKey" value={formData.razorpayKey || ''} onChange={handleChange} type={showKey ? 'text' : 'password'} />
                            <Button variant="outline" size="icon" onClick={() => setShowKey(!showKey)}>
                                <Eye className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="razorpaySecret">API Secret</Label>
                        <Input id="razorpaySecret" value={formData.razorpaySecret || ''} onChange={handleChange} type="password" />
                    </div>
                </div>

                <div className="border-t pt-6 space-y-4">
                    <h3 className="font-semibold text-emerald-600 flex items-center gap-2">
                        <CreditCard className="h-4 w-4" /> Cashfree Integration
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="cashfreeClientId">App ID (Client ID)</Label>
                            <Input id="cashfreeClientId" value={formData.cashfreeClientId || ''} onChange={handleChange} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="cashfreeMode">Environment</Label>
                            <Select
                                value={formData.cashfreeMode || 'sandbox'}
                                onValueChange={(val) => setFormData({ ...formData, cashfreeMode: val })}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="sandbox">Sandbox (Testing)</SelectItem>
                                    <SelectItem value="production">Production (Live)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="cashfreeClientSecret">Secret Key</Label>
                        <Input id="cashfreeClientSecret" value={formData.cashfreeClientSecret || ''} onChange={handleChange} type="password" />
                    </div>
                </div>

                <div className="border-t pt-6 space-y-4">
                    <div className="space-y-2">
                        <Label>Invoice Logo</Label>
                        <p className="text-xs text-muted-foreground mb-2">Upload a specific logo to be used only for invoices (overrides the Company Profile logo).</p>
                        <div className="flex items-center gap-4">
                            <div className="h-20 w-20 rounded-lg border-2 border-dashed flex items-center justify-center bg-muted overflow-hidden relative">
                                {formData.invoiceLogo ? (
                                    <img src={formData.invoiceLogo} alt="Invoice Logo" className="w-full h-full object-contain" />
                                ) : (
                                    <Upload className="h-6 w-6 text-muted-foreground" />
                                )}
                            </div>
                            <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileChange} />
                            <div className="flex gap-2">
                                <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                                    {formData.invoiceLogo ? 'Change Logo' : 'Upload Logo'}
                                </Button>
                                {formData.invoiceLogo && (
                                    <Button variant="destructive" size="icon" onClick={() => setFormData({ ...formData, invoiceLogo: "" })}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <div className="border-t pt-6 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="invoiceFormat">Invoice Prefix</Label>
                            <Input id="invoiceFormat" value={formData.invoiceFormat || ''} onChange={handleChange} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="taxRate">Default Tax %</Label>
                            <Input id="taxRate" type="number" value={formData.taxRate || ''} onChange={handleChange} />
                        </div>
                    </div>
                </div>

                <div className="border-t pt-6 space-y-4">
                    <div className="space-y-1">
                        <Label className="text-base font-bold">Invoice Footer & Contact Details</Label>
                        <p className="text-xs text-muted-foreground">Customize the contact badges and thank you banner displayed on invoices.</p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="invoiceFooterHeading">Footer Heading</Label>
                        <Input 
                            id="invoiceFooterHeading" 
                            value={formData.invoiceFooterHeading ?? 'THANK YOU FOR YOUR BUSINESS'} 
                            onChange={handleChange} 
                            placeholder="e.g. THANK YOU FOR YOUR BUSINESS" 
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="invoicePhone">Invoice Phone Number</Label>
                            <Input 
                                id="invoicePhone" 
                                value={formData.invoicePhone || ''} 
                                onChange={handleChange} 
                                placeholder="e.g. +91 7505974545" 
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="invoiceEmail">Invoice Email</Label>
                            <Input 
                                id="invoiceEmail" 
                                value={formData.invoiceEmail || ''} 
                                onChange={handleChange} 
                                placeholder="e.g. Info@nexprism.com" 
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="invoiceWebsite">Invoice Website</Label>
                            <Input 
                                id="invoiceWebsite" 
                                value={formData.invoiceWebsite || ''} 
                                onChange={handleChange} 
                                placeholder="e.g. nexprism.com" 
                            />
                        </div>
                    </div>
                </div>

                <div className="border-t pt-6 space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="termsAndConditions">Default Invoice Terms & Conditions</Label>
                        <textarea
                            id="termsAndConditions"
                            value={formData.termsAndConditions || ''}
                            onChange={handleChange}
                            className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                            placeholder="Enter the default Terms & Conditions to be printed on invoices..."
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="bankDetails">Bank Details (Displays on Invoices)</Label>
                        <textarea
                            id="bankDetails"
                            value={formData.bankDetails || ''}
                            onChange={handleChange}
                            className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                            placeholder="Enter Bank Name, Account Number, IFSC etc..."
                        />
                    </div>
                </div>

                <Button className="w-full" onClick={() => onSave(formData)} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? 'Saving...' : 'Save Billing Settings'}
                </Button>
            </CardContent>
        </Card>
    )
}

function NotificationsTab({ data, onSave, saving }: any) {
    const [prefs, setPrefs] = useState(data || {})

    useEffect(() => { setPrefs(data || {}) }, [data])

    const toggle = (key: string) => {
        const newPrefs = { ...prefs, [key]: !prefs[key] }
        setPrefs(newPrefs)
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Notifications & Alerts</CardTitle>
                <CardDescription>Manage notification preferences</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="space-y-4">
                    <h3 className="font-semibold flex items-center gap-2">
                        <Bell className="h-4 w-4" /> System Alerts
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                        {[
                            { key: 'taskOverdue', label: 'Overdue Alerts' },
                            { key: 'invoiceDue', label: 'Invoice Reminders' },
                            { key: 'clientApproval', label: 'Client Approvals' },
                            { key: 'projectDeadline', label: 'Project Deadlines' },
                        ].map((item) => (
                            <div key={item.key} className="flex items-center justify-between p-3 rounded-lg border bg-muted/20">
                                <span className="text-xs font-medium">{item.label}</span>
                                <Switch checked={prefs[item.key]} onCheckedChange={() => toggle(item.key)} scale-75 />
                            </div>
                        ))}
                    </div>
                </div>

                <div className="flex gap-4 pt-8 mt-4 border-t">
                    <Button className="w-full h-12 rounded-xl" onClick={() => onSave(prefs)} disabled={saving}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {saving ? 'Saving...' : 'Save Notification Preferences'}
                    </Button>
                </div>
            </CardContent>
        </Card >
    )
}

function EmailSettingsTab({ data, onSave, saving }: any) {
    const { toast } = useToast()
    const [showPassword, setShowPassword] = useState(false)
    const [testingSmtp, setTestingSmtp] = useState(false)
    const [testEmailInput, setTestEmailInput] = useState('')
    const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)

    const [formData, setFormData] = useState({
        host: data?.host || 'smtp.gmail.com',
        port: data?.port ?? 465,
        user: data?.user || 'nexprism@gmail.com',
        pass: data?.pass || '',
        fromEmail: data?.fromEmail || 'nexprism@gmail.com',
        fromName: data?.fromName || 'Nexprism CRM',
        secure: data?.secure ?? true
    })

    useEffect(() => {
        if (data) {
            setFormData({
                host: data.host || 'smtp.gmail.com',
                port: data.port ?? 465,
                user: data.user || 'nexprism@gmail.com',
                pass: data.pass || '',
                fromEmail: data.fromEmail || 'nexprism@gmail.com',
                fromName: data.fromName || 'Nexprism CRM',
                secure: data.secure ?? true
            })
            if (data.fromEmail) setTestEmailInput(data.fromEmail)
        }
    }, [data])

    const handleChange = (e: any) => {
        const { id, value, type, checked } = e.target
        setFormData(prev => ({
            ...prev,
            [id]: type === 'checkbox' ? checked : type === 'number' ? Number(value) : value
        }))
    }

    // Quick Gmail Preset
    const applyGmailPreset = () => {
        setFormData(prev => ({
            ...prev,
            host: 'smtp.gmail.com',
            port: 465,
            secure: true,
            user: prev.user || 'nexprism@gmail.com',
            fromEmail: prev.fromEmail || 'nexprism@gmail.com',
            fromName: prev.fromName || 'Nexprism Support'
        }))
        toast({ title: 'GMAIL PRESET APPLIED', description: 'Gmail SMTP server (smtp.gmail.com:465) applied.' })
    }

    // Test SMTP API call
    const handleTestSmtp = async () => {
        if (!formData.user || !formData.pass) {
            toast({ title: 'REQUIRED FIELDS', description: 'Please enter Email and App Password before testing.', variant: 'destructive' })
            return
        }

        setTestingSmtp(true)
        setTestResult(null)
        try {
            const recipient = testEmailInput || formData.fromEmail || formData.user
            const res = await api.post('/settings/test-smtp', {
                ...formData,
                fromEmail: recipient
            })
            setTestResult({ success: true, message: res.data.message || 'SMTP Verified & Test Email Sent Successfully!' })
            toast({ title: 'SMTP SUCCESS', description: 'Connection verified successfully!', variant: 'success' })
        } catch (error: any) {
            console.error('SMTP test error:', error)
            const errMsg = error.response?.data?.message || error.message || 'SMTP Connection Failed'
            setTestResult({ success: false, message: errMsg })
            toast({ title: 'SMTP TEST FAILED', description: errMsg, variant: 'destructive' })
        } finally {
            setTestingSmtp(false)
        }
    }

    return (
        <Card className="border shadow-xs">
            <CardHeader className="border-b bg-muted/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <CardTitle className="text-xl font-bold flex items-center gap-2">
                            <Mail className="h-5 w-5 text-primary" /> Gmail & SMTP Email Configuration
                        </CardTitle>
                        <CardDescription className="text-xs mt-1">
                            Configure Gmail SMTP to send automated system emails, offer letters, invoices, and password resets.
                        </CardDescription>
                    </div>

                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={applyGmailPreset}
                        className="h-9 text-xs font-bold gap-1.5 border-primary/30 text-primary hover:bg-primary/10"
                    >
                        <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                        Apply Gmail Preset
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="space-y-6 pt-6">
                {/* SMTP Credentials Form */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label htmlFor="host" className="text-xs font-bold">SMTP Host / Server *</Label>
                        <Input
                            id="host"
                            value={formData.host}
                            onChange={handleChange}
                            placeholder="smtp.gmail.com"
                            className="h-10 text-xs font-medium"
                        />
                        <p className="text-[11px] text-muted-foreground">Default Gmail server: <code className="bg-muted px-1 rounded">smtp.gmail.com</code></p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                            <Label htmlFor="port" className="text-xs font-bold">SMTP Port *</Label>
                            <Input
                                id="port"
                                type="number"
                                value={formData.port}
                                onChange={handleChange}
                                placeholder="465"
                                className="h-10 text-xs font-medium"
                            />
                            <p className="text-[11px] text-muted-foreground">465 (SSL) or 587 (TLS)</p>
                        </div>

                        <div className="space-y-2">
                            <Label className="text-xs font-bold">SSL / TLS Connection</Label>
                            <div className="h-10 flex items-center justify-between px-3 rounded-xl border bg-muted/20">
                                <span className="text-xs font-semibold">{formData.secure ? 'SSL (Port 465)' : 'TLS (Port 587)'}</span>
                                <Switch
                                    checked={formData.secure}
                                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, secure: checked, port: checked ? 465 : 587 }))}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="user" className="text-xs font-bold">Gmail Email Address (User) *</Label>
                        <Input
                            id="user"
                            type="email"
                            value={formData.user}
                            onChange={handleChange}
                            placeholder="nexprism@gmail.com"
                            className="h-10 text-xs font-medium"
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="pass" className="text-xs font-bold">Gmail App Password *</Label>
                        <div className="relative">
                            <Input
                                id="pass"
                                type={showPassword ? 'text' : 'password'}
                                value={formData.pass}
                                onChange={handleChange}
                                placeholder="kjtx lbqc ytbw cdnm"
                                className="h-10 text-xs font-medium pr-10"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">16-character Google App Password (without spaces or with spaces)</p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="fromName" className="text-xs font-bold">Sender Display Name</Label>
                        <Input
                            id="fromName"
                            value={formData.fromName}
                            onChange={handleChange}
                            placeholder="Nexprism Support"
                            className="h-10 text-xs font-medium"
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="fromEmail" className="text-xs font-bold">Sender Email Address (From)</Label>
                        <Input
                            id="fromEmail"
                            type="email"
                            value={formData.fromEmail}
                            onChange={handleChange}
                            placeholder="nexprism@gmail.com"
                            className="h-10 text-xs font-medium"
                        />
                    </div>
                </div>

                {/* Gmail App Password Instructions Card */}
                <div className="p-4 rounded-xl border bg-amber-500/10 border-amber-500/30 text-xs space-y-2">
                    <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                        <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>How to get your Gmail App Password:</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-muted-foreground leading-relaxed pl-1">
                        <li>Go to your Google Account (myaccount.google.com) & turn on <b>2-Step Verification</b>.</li>
                        <li>Search for <b>App Passwords</b> under Security.</li>
                        <li>Create an app named "CRM" and copy the generated 16-character password into the <b>Gmail App Password</b> field above.</li>
                    </ol>
                </div>

                {/* Test Connection Section */}
                <div className="p-4 rounded-xl border bg-card space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="space-y-0.5">
                            <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                <Send className="h-3.5 w-3.5 text-primary" /> Test SMTP Connection & Send Test Email
                            </h4>
                            <p className="text-[11px] text-muted-foreground">Send a real-time verification email to ensure SMTP credentials work.</p>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <Input
                            value={testEmailInput}
                            onChange={(e) => setTestEmailInput(e.target.value)}
                            placeholder="Enter recipient email (e.g. nexprism@gmail.com)..."
                            className="h-9 text-xs flex-1"
                        />
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={handleTestSmtp}
                            disabled={testingSmtp}
                            className="h-9 text-xs font-bold shrink-0"
                        >
                            {testingSmtp ? (
                                <>
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-primary" /> Verifying Connection...
                                </>
                            ) : (
                                <>
                                    <CheckCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> Send Test Email
                                </>
                            )}
                        </Button>
                    </div>

                    {testResult && (
                        <div className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                            testResult.success 
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300' 
                                : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                        }`}>
                            {testResult.success ? <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" /> : <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />}
                            <span>{testResult.message}</span>
                        </div>
                    )}
                </div>

                {/* Save Settings Button */}
                <div className="pt-2 border-t flex justify-end">
                    <Button
                        onClick={() => onSave(formData)}
                        disabled={saving}
                        className="h-10 px-6 text-xs font-bold bg-primary hover:bg-primary/90"
                    >
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {saving ? 'Saving SMTP Settings...' : 'Save SMTP Settings'}
                    </Button>
                </div>
            </CardContent>
        </Card>
    )
}

function RolesPermissionsTab({ data, onSave, saving }: any) {
    const [roles, setRoles] = useState<any[]>(data || [])
    const [selectedRoleIndex, setSelectedRoleIndex] = useState(0)
    const { toast } = useToast()

    useEffect(() => { if (data) setRoles(data) }, [data])

    const isProtectedRole = (roleName: string) => {
        const protectedNames = ['admin', 'owner']
        return protectedNames.includes((roleName || '').toLowerCase())
    }

    const handleDeleteRole = async (idx: number) => {
        const roleToDelete = roles[idx]
        if (!roleToDelete) return
        const roleLabel = roleToDelete.label || roleToDelete.name

        if (isProtectedRole(roleToDelete.name)) {
            toast({
                title: "Cannot Delete System Role",
                description: "Default Administrator and Owner roles cannot be deleted.",
                variant: "destructive"
            })
            return
        }

        if (!await appConfirm(`Are you sure you want to delete the role "${roleLabel}"?`)) return

        const newRoles = roles.filter((_, i) => i !== idx)
        setRoles(newRoles)
        const nextIndex = Math.max(0, Math.min(selectedRoleIndex, newRoles.length - 1))
        setSelectedRoleIndex(nextIndex)
        onSave(newRoles)
    }

    const handlePermissionChange = (module: string, action: string, checked: boolean) => {
        const newRoles = [...roles]
        if (!newRoles[selectedRoleIndex].permissions) newRoles[selectedRoleIndex].permissions = {}
        if (!newRoles[selectedRoleIndex].permissions[module]) newRoles[selectedRoleIndex].permissions[module] = {}
        if (!newRoles[selectedRoleIndex].permissions[module][action]) newRoles[selectedRoleIndex].permissions[module][action] = false
        newRoles[selectedRoleIndex].permissions[module][action] = checked
        setRoles(newRoles)
    }

    const handleNestedChange = (module: string, sub: string, key: string, checked: boolean) => {
        const newRoles = [...roles]
        if (!newRoles[selectedRoleIndex].permissions) newRoles[selectedRoleIndex].permissions = {}
        if (!newRoles[selectedRoleIndex].permissions[module]) newRoles[selectedRoleIndex].permissions[module] = {}
        if (!newRoles[selectedRoleIndex].permissions[module][sub]) newRoles[selectedRoleIndex].permissions[module][sub] = {}

        newRoles[selectedRoleIndex].permissions[module][sub][key] = checked
        setRoles(newRoles)
    }

    const modules = [
        'dashboard', 'user_tracker', 'clients', 'leads', 'projects',
        'tasks', 'team', 'attendance', 'time_tracking', 'invoices',
        'amc', 'domains', 'hosting',
        'quotations', 'templates', 'expenses', 'payroll', 'tickets',
        'chat', 'project_chat', 'reports', 'files', 'settings'
    ]
    const actions = ['view', 'create', 'edit', 'delete']

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle>Roles & Permissions</CardTitle>
                    <CardDescription>Manage granular access controls for each role</CardDescription>
                </div>
                <Button onClick={() => onSave(roles)} disabled={saving} className="brand-gradient border-none shadow-md">
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? 'Saving...' : 'Save All Changes'}
                </Button>
            </CardHeader>
            <CardContent className="flex flex-col md:flex-row gap-6">
                <div className="w-full md:w-1/4 border-r pr-0 md:pr-4 space-y-2">
                    {roles.map((role, idx) => {
                        const isProtected = isProtectedRole(role.name)
                        const isSelected = selectedRoleIndex === idx

                        return (
                            <div
                                key={idx}
                                className={`p-2.5 rounded-lg cursor-pointer font-medium flex items-center justify-between transition-all ${
                                    isSelected ? 'bg-primary text-primary-foreground shadow-sm' : 'hover:bg-muted text-foreground'
                                }`}
                                onClick={() => setSelectedRoleIndex(idx)}
                            >
                                <span className="truncate pr-2">{role.label || role.name}</span>
                                {!isProtected && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleDeleteRole(idx); }}
                                        className={`p-1 rounded-md transition-colors ${
                                            isSelected 
                                            ? 'text-primary-foreground/70 hover:text-white hover:bg-white/20' 
                                            : 'text-muted-foreground hover:text-destructive hover:bg-destructive/10'
                                        }`}
                                        title={`Delete ${role.label || role.name}`}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </button>
                                )}
                            </div>
                        )
                    })}
                    <Button variant="outline" className="w-full mt-4 border-dashed" onClick={() => {
                        setRoles([...roles, { name: `custom_role_${roles.length}`, label: 'New Role', permissions: {} }])
                        setSelectedRoleIndex(roles.length)
                    }}>
                        <Plus className="mr-2 h-4 w-4" /> Add Role
                    </Button>
                </div>
                <div className="flex-1 space-y-6">
                    {roles[selectedRoleIndex] && (
                        <>
                            <div className="flex items-center justify-between gap-4 p-4 bg-muted/20 rounded-xl border border-dashed">
                                <div className="flex-1 space-y-1">
                                    <Label className="text-xs text-muted-foreground uppercase font-bold">Role Label</Label>
                                    <Input
                                        value={roles[selectedRoleIndex].label || ''}
                                        className="font-bold text-base bg-background"
                                        onChange={(e) => {
                                            const newRoles = [...roles]
                                            newRoles[selectedRoleIndex].label = e.target.value
                                            if (!isProtectedRole(newRoles[selectedRoleIndex].name)) {
                                                newRoles[selectedRoleIndex].name = e.target.value.toLowerCase().replace(/\s+/g, '_')
                                            }
                                            setRoles(newRoles)
                                        }}
                                    />
                                </div>
                                {!isProtectedRole(roles[selectedRoleIndex].name) && (
                                    <Button
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => handleDeleteRole(selectedRoleIndex)}
                                        className="flex items-center gap-1.5 self-end rounded-lg font-bold text-xs"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                        Delete Role
                                    </Button>
                                )}
                            </div>
                            <div className="border rounded-lg overflow-hidden">
                                <div className="grid grid-cols-5 gap-4 bg-muted p-3 font-medium text-sm">
                                    <div className="col-span-1">Module</div>
                                    <div className="col-span-4 text-center">Permissions & Actions</div>
                                </div>
                                {modules.map(module => {
                                    const customActions = {
                                        chat: ['view', 'reply'],
                                        project_chat: ['view', 'message'],
                                        files: ['view', 'upload', 'delete'],
                                        attendance: ['view', 'manage'],
                                        time_tracking: ['view', 'manage'],
                                        payroll: ['view', 'manage'],
                                        dashboard: ['view'],
                                        settings: ['view', 'edit'],
                                        reports: ['view']
                                    } as any

                                    const currentActions = customActions[module] || actions

                                    return (
                                        <div key={module} className="grid grid-cols-5 gap-4 items-center border-t p-3 hover:bg-muted/5">
                                            <div className="capitalize font-medium text-sm">{module.replace('_', ' ')}</div>
                                            <div className="col-span-4 grid grid-cols-4 gap-4">
                                                {currentActions.map((action: string) => (
                                                    <div key={action} className="flex flex-col items-center gap-1">
                                                        <input
                                                            type="checkbox"
                                                            checked={roles[selectedRoleIndex]?.permissions?.[module]?.[action] || false}
                                                            onChange={(e) => handlePermissionChange(module, action, e.target.checked)}
                                                            className="h-4 w-4 accent-primary cursor-pointer"
                                                        />
                                                        <span className="text-[10px] capitalize text-muted-foreground">{action}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>

                            <div className="mt-8 border-t pt-6">
                                <h3 className="font-medium mb-4">Detailed Visibility Controls</h3>
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                    <div>
                                        <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
                                            <Building2 className="h-4 w-4" /> Dashboard Widgets
                                        </h4>
                                        <div className="grid grid-cols-2 gap-3">
                                            {['Revenue', 'Tasks', 'Projects', 'Clients'].map(item => {
                                                const key = item.toLowerCase()
                                                return (
                                                    <label key={key} className="flex items-center gap-2 text-sm cursor-pointer border p-2 rounded hover:bg-muted/50">
                                                        <input
                                                            type="checkbox"
                                                            checked={roles[selectedRoleIndex]?.permissions?.dashboard?.widgets?.[key] || false}
                                                            onChange={(e) => handleNestedChange('dashboard', 'widgets', key, e.target.checked)}
                                                            className="h-4 w-4 accent-primary"
                                                        />
                                                        {item}
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
                                            <FolderKanban className="h-4 w-4" /> Project Fields
                                        </h4>
                                        <div className="grid grid-cols-2 gap-3">
                                            {['Budget', 'Invoices', 'Team', 'Client', 'Chat'].map(item => {
                                                const key = item.toLowerCase()
                                                return (
                                                    <label key={key} className="flex items-center gap-2 text-sm cursor-pointer border p-2 rounded hover:bg-muted/50">
                                                        <input
                                                            type="checkbox"
                                                            checked={roles[selectedRoleIndex]?.permissions?.projects?.fields?.[key] || false}
                                                            onChange={(e) => handleNestedChange('projects', 'fields', key, e.target.checked)}
                                                            className="h-4 w-4 accent-primary"
                                                        />
                                                        Show {item}
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>

                                    <div className="col-span-1 lg:col-span-2 border-t pt-4 mt-2">
                                        <h4 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
                                            <Shield className="h-4 w-4" /> Data Access Scope
                                        </h4>
                                        <div className="flex flex-col gap-3">
                                            <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/20">
                                                <div className="flex-1">
                                                    <div className="font-medium text-sm">View All System Data (Overall Overview)</div>
                                                    <div className="text-xs text-muted-foreground">If ON, user sees company-wide stats. If OFF, they only see their assigned data.</div>
                                                </div>
                                                <Switch
                                                    checked={roles[selectedRoleIndex]?.permissions?.dashboard?.scope?.view_all || false}
                                                    onCheckedChange={(checked) => handleNestedChange('dashboard', 'scope', 'view_all', checked)}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <Button className="mt-6" onClick={() => onSave(roles)} disabled={saving}>
                                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {saving ? 'Saving...' : 'Save Roles & Permissions'}
                            </Button>
                        </>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}

function DashboardBuilderTab({ data, availableRoles, onSave, saving }: any) {
    const [layouts, setLayouts] = useState<any>(data || {})
    const [selectedRole, setSelectedRole] = useState('owner')

    useEffect(() => { if (data) setLayouts(data) }, [data])

    const defaultSections = [
        { id: 'hero', label: 'Brand Hero', desc: 'Welcome banner and top-level summary', subItems: ['welcome_msg', 'mini_stats'] },
        { id: 'session', label: 'Attendance Hub', desc: 'Clock in/out and session timer', subItems: ['timer', 'clock_actions'] },
        { id: 'financials', label: 'Financial Overview', desc: 'Revenue, Expenses, Profit metrics', subItems: ['revenue', 'expenses', 'profit', 'outstanding'] },
        { id: 'subscriptions', label: 'AMC & Domains', desc: 'Track expiring AMCs and domain renewals', subItems: ['amc_expiring', 'domain_renewals', 'hosting_expiry'] },
        { id: 'analytics', label: 'Financial Analytics', desc: 'Revenue vs Expense chart', subItems: ['revenue_trend', 'expense_trend'] },
        { id: 'funnel', label: 'Lead Funnel', desc: 'Lead status distribution chart', subItems: ['conversion', 'velocity'] },
        { id: 'deadlines', label: 'Urgent Tasks', desc: 'Tasks approaching due dates', subItems: ['overdue', 'upcoming'] },
        { id: 'health', label: 'Operational Health', desc: 'Completion rates and utilization', subItems: ['success_rate', 'throughput'] },
        { id: 'activity', label: 'Recent Activity', desc: 'Log of latest system actions', subItems: ['system_logs', 'user_actions'] },
        { id: 'tasks', label: 'Task Center', desc: 'Summary of task statuses and distribution', subItems: ['todo', 'in_progress', 'review', 'done'] },
        { id: 'projects_overview', label: 'Projects Overview', desc: 'Quick stats of projects assigned to the user', subItems: ['planning', 'active', 'on_hold', 'completed'] },
        { id: 'support_tickets', label: 'Support Tickets', desc: 'Overview of client support requests', subItems: ['open', 'resolved', 'critical'] },
        { id: 'chat_hub', label: 'Communication Hub', desc: 'Recent messages from Project and Live Chat', subItems: ['project_messages', 'live_messages'] },
    ]

    const getInitialLayout = (role: string) => {
        if (role === 'client') {
            return {
                enabledSections: ['hero', 'projects_overview', 'tasks', 'support_tickets', 'financials'],
                customLabels: { financials: 'Payment Summary', tasks: 'Project Tasks', projects_overview: 'My Active Projects' },
                sectionOrder: ['hero', 'projects_overview', 'tasks', 'support_tickets', 'financials'],
                hiddenSubItems: ['revenue', 'expenses', 'profit', 'timer', 'clock_actions', 'system_logs', 'attendance']
            }
        }
        if (role === 'employee') {
            return {
                enabledSections: ['hero', 'session', 'tasks', 'deadlines', 'projects_overview'],
                customLabels: {},
                sectionOrder: ['hero', 'session', 'tasks', 'deadlines', 'projects_overview'],
                hiddenSubItems: ['financials', 'analytics', 'revenue', 'expenses', 'profit']
            }
        }
        return {
            enabledSections: ['hero', 'session', 'financials', 'analytics', 'deadlines', 'tasks', 'projects_overview', 'support_tickets', 'funnel', 'health', 'activity'],
            customLabels: {},
            sectionOrder: ['hero', 'session', 'financials', 'analytics', 'deadlines', 'tasks', 'projects_overview', 'support_tickets', 'funnel', 'health', 'activity'],
            hiddenSubItems: []
        }
    }

    const roleLayout = layouts[selectedRole] || getInitialLayout(selectedRole)

    const updateRoleLayout = (updates: any) => {
        const newLayouts = {
            ...layouts,
            [selectedRole]: { ...roleLayout, ...updates }
        }
        setLayouts(newLayouts)
    }

    const toggleSection = (id: string) => {
        const enabled = roleLayout.enabledSections || []
        const newEnabled = enabled.includes(id)
            ? enabled.filter((i: string) => i !== id)
            : [...enabled, id]
        updateRoleLayout({ enabledSections: newEnabled })
    }

    const moveSection = (id: string, direction: 'up' | 'down') => {
        const existingOrder = roleLayout.sectionOrder || []
        const defaultIds = defaultSections.map(s => s.id)
        const missingSections = defaultIds.filter(mid => !existingOrder.includes(mid))
        const order = [...existingOrder, ...missingSections]

        const idx = order.indexOf(id)
        if (idx === -1) return
        if (direction === 'up' && idx > 0) {
            [order[idx], order[idx - 1]] = [order[idx - 1], order[idx]]
        } else if (direction === 'down' && idx < order.length - 1) {
            [order[idx], order[idx + 1]] = [order[idx + 1], order[idx]]
        }
        updateRoleLayout({ sectionOrder: order })
    }

    const setCustomLabel = (id: string, label: string) => {
        const labels = { ...(roleLayout.customLabels || {}), [id]: label }
        updateRoleLayout({ customLabels: labels })
    }

    const toggleSubItem = (itemId: string) => {
        const hidden = roleLayout.hiddenSubItems || []
        const newHidden = hidden.includes(itemId)
            ? hidden.filter((i: string) => i !== itemId)
            : [...hidden, itemId]
        updateRoleLayout({ hiddenSubItems: newHidden })
    }

    return (
        <Card className="border-none shadow-none bg-transparent">
            <CardHeader className="px-0 pt-0">
                <CardTitle className="text-2xl font-black flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-xl text-primary">
                        <Layout className="h-6 w-6" />
                    </div>
                    Dashboard Master Control
                </CardTitle>
                <CardDescription className="text-sm font-medium">
                    Detailed management of widget visibility, labels, and hierarchy for each user tier.
                </CardDescription>
            </CardHeader>

            <CardContent className="px-0 space-y-8">
                {/* Role Selector & Data Scope */}
                <div className="flex flex-col md:flex-row gap-6 items-start md:items-center justify-between">
                    <div className="flex flex-wrap gap-2 p-1.5 bg-muted/50 backdrop-blur-sm border rounded-2xl w-fit max-w-full">
                        {(availableRoles && availableRoles.length > 0 ? availableRoles : [
                            { name: 'owner', label: 'Owner' },
                            { name: 'admin', label: 'Admin' },
                            { name: 'pm', label: 'PM' },
                            { name: 'employee', label: 'Employee' }
                        ]).map((role: any) => (
                            <button
                                key={role.name}
                                onClick={() => setSelectedRole(role.name)}
                                className={`px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all duration-300 ${selectedRole === role.name ? 'bg-background text-primary shadow-lg scale-105' : 'text-muted-foreground hover:text-foreground hover:bg-background/50'}`}
                            >
                                {role.label || role.name}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-4 bg-muted/30 p-3 rounded-2xl border border-dashed">
                        <div className="text-right">
                            <p className="text-[10px] font-black uppercase tracking-widest leading-none">Data Visibility Scale</p>
                            <p className="text-[9px] text-muted-foreground mt-1">{roleLayout.view_all ? 'OVERALL COMPANY VIEW' : 'PERSONAL ASSIGNED VIEW'}</p>
                        </div>
                        <Switch
                            checked={roleLayout.view_all || false}
                            onCheckedChange={(checked) => updateRoleLayout({ view_all: checked })}
                        />
                    </div>
                </div>

                {/* Detailed Builder */}
                <div className="space-y-4">
                    {(() => {
                        const existingOrder = roleLayout.sectionOrder || []
                        const defaultIds = defaultSections.map(s => s.id)
                        // All sections from default that are NOT in existingOrder
                        const missingSections = defaultIds.filter(id => !existingOrder.includes(id))
                        const combinedOrder = [...existingOrder, ...missingSections]

                        return combinedOrder.map((sectionId: string) => {
                            const section = defaultSections.find(s => s.id === sectionId)
                            if (!section) return null
                            const isEnabled = (roleLayout.enabledSections || []).includes(sectionId)

                            return (
                                <div key={sectionId} className={`group bg-card border rounded-[2rem] overflow-hidden transition-all duration-500 ${isEnabled ? 'ring-2 ring-primary/20 shadow-xl' : 'opacity-60 grayscale-[0.5]'}`}>
                                    <div className="p-6 flex items-center justify-between gap-6">
                                        <div className="flex items-center gap-5 flex-1">
                                            <div className="flex flex-col gap-1">
                                                <button onClick={() => moveSection(sectionId, 'up')} className="p-1 hover:text-primary transition-colors"><ChevronUp className="h-4 w-4" /></button>
                                                <button onClick={() => moveSection(sectionId, 'down')} className="p-1 hover:text-primary transition-colors"><ChevronDown className="h-4 w-4" /></button>
                                            </div>

                                            <div className={`p-4 rounded-2xl transition-all duration-500 ${isEnabled ? 'bg-primary/10 text-primary scale-110 rotate-3' : 'bg-muted text-muted-foreground'}`}>
                                                <GripVertical className="h-5 w-5" />
                                            </div>

                                            <div className="space-y-1.5 flex-1">
                                                <div className="flex items-center gap-3">
                                                    <Input
                                                        value={roleLayout.customLabels?.[sectionId] || section.label}
                                                        onChange={(e) => setCustomLabel(sectionId, e.target.value)}
                                                        className="h-8 font-black text-sm bg-transparent border-none p-0 focus-visible:ring-0 w-fit min-w-[200px]"
                                                        placeholder="Edit label..."
                                                    />
                                                    {!isEnabled && <Badge variant="outline" className="text-[9px] font-black uppercase opacity-60">Disabled</Badge>}
                                                </div>
                                                <p className="text-xs font-medium text-muted-foreground">{section.desc}</p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-4">
                                            <div onClick={() => toggleSection(sectionId)} className={`w-14 h-8 rounded-full p-1 cursor-pointer transition-all duration-500 ${isEnabled ? 'bg-primary' : 'bg-muted'}`}>
                                                <div className={`w-6 h-6 rounded-full bg-white shadow-sm transition-all duration-500 ${isEnabled ? 'translate-x-6' : 'translate-x-0'}`} />
                                            </div>
                                        </div>
                                    </div>

                                    {isEnabled && (
                                        <div className="px-10 pb-8 pt-2 border-t border-dashed bg-muted/20">
                                            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground mb-4">Metric Visibility Control</h4>
                                            <div className="flex flex-wrap gap-3">
                                                {section.subItems.map(item => {
                                                    const isHidden = (roleLayout.hiddenSubItems || []).includes(item)
                                                    return (
                                                        <button
                                                            key={item}
                                                            onClick={() => toggleSubItem(item)}
                                                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all duration-300 ${!isHidden ? 'bg-primary/10 border-primary/30 text-primary shadow-sm' : 'bg-background border-border text-muted-foreground hover:border-primary/20'}`}
                                                        >
                                                            {item === 'efficiency' ? 'Completed Tasks' : item === 'utilization' ? 'Hours Logged' : item === 'performance_index' ? 'Performance Index' : item.replace('_', ' ')}
                                                            {!isHidden ? ' (Shown)' : ' (Hidden)'}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        })
                    })()}
                </div>

                {/* Save Hub */}
                <div className="sticky bottom-6 z-50">
                    <div className="bg-slate-950 text-white p-6 rounded-[2.5rem] shadow-2xl border border-white/10 flex items-center justify-between group">
                        <div className="flex items-center gap-4">
                            <div className="p-3 bg-white/10 rounded-2xl group-hover:scale-110 transition-transform duration-500">
                                <Save className="h-6 w-6 text-emerald-400" />
                            </div>
                            <div>
                                <h4 className="font-bold text-lg leading-none">Commit Configuration</h4>
                                <p className="text-xs text-slate-400 font-medium mt-1 uppercase tracking-widest">Apply unique layout to {selectedRole} experience</p>
                            </div>
                        </div>
                        <Button
                            onClick={() => onSave(layouts)}
                            disabled={saving}
                            className={`h-14 px-10 rounded-2xl brand-gradient text-white font-black hover:scale-[1.05] active:scale-95 transition-all shadow-[0_15px_30px_-10px_rgba(37,99,235,0.4)] border-none ${saving ? 'animate-pulse opacity-80' : ''}`}
                        >
                            {saving ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
                            {saving ? 'SAVING CONFIGURATION...' : 'UPDATE PRODUCTION ENGINE'}
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}

function WhatsAppSettingsTab({ data, onSave, saving }: any) {
    const { toast } = useToast()
    const [connectionMode, setConnectionMode] = useState<'qr_code' | 'cloud_api'>('qr_code')
    const [formData, setFormData] = useState(data || {
        connectionMode: 'qr_code',
        phoneNumberId: '',
        accessToken: '',
        businessAccountId: '',
        webhookVerifyToken: 'nexcrm_wa_secret',
        autoCreateLead: true,
        defaultStage: 'new',
        templateName: 'invoice_notification',
        enabled: true
    })
    const [showToken, setShowToken] = useState(false)
    const [copied, setCopied] = useState(false)

    // QR Session State
    const [qrStatus, setQrStatus] = useState<'disconnected' | 'qr_ready' | 'connected'>('disconnected')
    const [connectedPhone, setConnectedPhone] = useState('')
    const [connectedAt, setConnectedAt] = useState<string | null>(null)
    const [qrCodeDataURI, setQrCodeDataURI] = useState('')
    const [refreshingQr, setRefreshingQr] = useState(false)
    const [syncingChats, setSyncingChats] = useState(false)

    // Simulator State
    const [testPhone, setTestPhone] = useState('919876543210')
    const [testName, setTestName] = useState('Rohan Sharma')
    const [testMessage, setTestMessage] = useState('Hello! I want information about your CRM packages.')
    const [testNotes, setTestNotes] = useState('Interested in 5 user licenses & mobile support.')
    const [testingWebhook, setTestingWebhook] = useState(false)

    useEffect(() => {
        if (data) {
            setFormData({
                connectionMode: 'qr_code',
                webhookVerifyToken: 'nexcrm_wa_secret',
                autoCreateLead: true,
                defaultStage: 'new',
                enabled: true,
                ...data
            })
            if (data.connectionMode) setConnectionMode(data.connectionMode)
        }
        fetchQrSession()
    }, [data])

    useEffect(() => {
        let interval: any;
        if (connectionMode === 'qr_code') {
            interval = setInterval(() => {
                fetchQrSession();
            }, 3000); // Poll every 3 seconds
        }
        return () => clearInterval(interval);
    }, [connectionMode]);

    const fetchQrSession = async () => {
        try {
            const res = await api.get('/whatsapp/qr-session')
            if (res.data) {
                setQrStatus(res.data.status || 'disconnected')
                setConnectedPhone(res.data.connectedPhone || '')
                setConnectedAt(res.data.connectedAt ? new Date(res.data.connectedAt).toLocaleString() : null)
                if (res.data.qrCodeDataURI) setQrCodeDataURI(res.data.qrCodeDataURI)
            }
        } catch (e) {
            console.error("Failed to fetch QR session", e)
        }
    }

    const handleRefreshQr = async () => {
        setRefreshingQr(true)
        await fetchQrSession()
        setTimeout(() => setRefreshingQr(false), 500)
    }

    const handleSyncChats = async () => {
        setSyncingChats(true)
        try {
            const res = await api.post('/whatsapp/sync-chats', { chatLimit: 50, messageLimit: 20 })
            toast({
                title: 'SYNC INITIATED 🎉',
                description: res.data.message || 'Background sync has started. It may take a few minutes.',
                variant: 'success'
            })
        } catch (error: any) {
            toast({ 
                title: 'SYNC ERROR', 
                description: error.response?.data?.message || 'Failed to sync historical chats', 
                variant: 'destructive' 
            })
        } finally {
            setSyncingChats(false)
        }
    }

    const handleDisconnectDevice = async () => {
        try {
            await api.post('/whatsapp/disconnect-device')
            setQrStatus('disconnected')
            setConnectedPhone('')
            setConnectedAt(null)
            toast({ title: 'UNLINKED', description: 'WhatsApp session disconnected.' })
        } catch (error: any) {
            toast({ title: 'DISCONNECT ERROR', description: 'Failed to disconnect session', variant: 'destructive' })
        }
    }

    const handleChange = (e: any) => {
        const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value
        setFormData({ ...formData, [e.target.id]: value })
    }

    const webhookUrl = typeof window !== 'undefined'
        ? `${window.location.origin.replace(':5173', ':5000')}/api/whatsapp/webhook`
        : '/api/whatsapp/webhook'

    const handleCopyWebhook = () => {
        navigator.clipboard.writeText(webhookUrl)
        setCopied(true)
        toast({ title: 'COPIED!', description: 'Webhook Callback URL copied to clipboard.' })
        setTimeout(() => setCopied(false), 2000)
    }

    const handleRunTestWebhook = async () => {
        if (!testPhone.trim()) {
            toast({ title: 'REQUIRED FIELD', description: 'Please enter a test phone number.', variant: 'destructive' })
            return
        }
        setTestingWebhook(true)
        try {
            const res = await api.post('/whatsapp/test-webhook', {
                phone: testPhone,
                name: testName,
                message: testMessage,
                notes: testNotes
            })
            toast({
                title: 'WEBHOOK TEST SUCCESS',
                description: res.data.message || 'WhatsApp message ingested successfully!',
                variant: 'success'
            })
        } catch (error: any) {
            toast({
                title: 'TEST FAILED',
                description: error.response?.data?.message || 'Failed to simulate WhatsApp webhook',
                variant: 'destructive'
            })
        } finally {
            setTestingWebhook(false)
        }
    }


    return (
        <Card className="border-none shadow-none bg-transparent space-y-6">
            <CardHeader className="px-0 pt-0">
                <div className="flex items-center justify-between flex-wrap gap-4">
                    <div>
                        <CardTitle className="text-2xl font-black flex items-center gap-3">
                            <div className="p-2 bg-green-500/10 rounded-xl text-green-600">
                                <MessageSquare className="h-6 w-6" />
                            </div>
                            WhatsApp Integration & Automation
                        </CardTitle>
                        <CardDescription className="text-sm font-medium mt-1">
                            Connect your WhatsApp account via QR Code scan or Meta Cloud API for automated lead capture & chat notes.
                        </CardDescription>
                    </div>

                    <div className="flex bg-muted/40 p-1 rounded-xl border">
                        <Button
                            variant={connectionMode === 'qr_code' ? 'default' : 'ghost'}
                            size="sm"
                            onClick={() => {
                                setConnectionMode('qr_code')
                                setFormData({ ...formData, connectionMode: 'qr_code' })
                            }}
                            className="rounded-lg text-xs font-bold gap-2"
                        >
                            <QrCode className="h-4 w-4" />
                            Scan QR Code
                        </Button>
                        <Button
                            variant={connectionMode === 'cloud_api' ? 'default' : 'ghost'}
                            size="sm"
                            onClick={() => {
                                setConnectionMode('cloud_api')
                                setFormData({ ...formData, connectionMode: 'cloud_api' })
                            }}
                            className="rounded-lg text-xs font-bold gap-2"
                        >
                            <MessageSquare className="h-4 w-4" />
                            Meta Cloud API
                        </Button>
                    </div>
                </div>
            </CardHeader>

            <CardContent className="px-0 space-y-6">
                {/* Global Toggle & Lead Auto-Creation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between p-4 rounded-2xl border bg-muted/20">
                        <div className="space-y-0.5">
                            <Label className="text-sm font-black uppercase tracking-wider">Enable WhatsApp Integration</Label>
                            <p className="text-xs text-muted-foreground">Master switch for WhatsApp webhooks & direct messaging.</p>
                        </div>
                        <Switch
                            id="enabled"
                            checked={formData.enabled}
                            onCheckedChange={(checked) => setFormData({ ...formData, enabled: checked })}
                        />
                    </div>

                    <div className="flex items-center justify-between p-4 rounded-2xl border bg-muted/20">
                        <div className="space-y-0.5">
                            <Label className="text-sm font-black uppercase tracking-wider">Auto-Create Leads</Label>
                            <p className="text-xs text-muted-foreground">New WhatsApp numbers will automatically become pipeline leads.</p>
                        </div>
                        <Switch
                            id="autoCreateLead"
                            checked={formData.autoCreateLead}
                            onCheckedChange={(checked) => setFormData({ ...formData, autoCreateLead: checked })}
                        />
                    </div>
                </div>

                {/* QR CODE SCANNER SECTION */}
                {connectionMode === 'qr_code' && (
                    <div className="p-6 rounded-2xl border bg-card shadow-sm space-y-6 border-green-500/30">
                        <div className="flex items-center justify-between border-b pb-4">
                            <div className="flex items-center gap-2 text-green-600 font-black text-sm uppercase tracking-wider">
                                <QrCode className="h-5 w-5" />
                                <span>SCAN QR CODE TO LINK WHATSAPP PHONE</span>
                            </div>
                            <div className="flex items-center gap-2">
                                {qrStatus === 'connected' ? (
                                    <Badge className="bg-green-600 text-white font-bold flex items-center gap-1.5 px-3 py-1 text-xs">
                                        <Wifi className="h-3.5 w-3.5" />
                                        CONNECTED
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="text-amber-600 border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 font-bold flex items-center gap-1.5 px-3 py-1 text-xs">
                                        <WifiOff className="h-3.5 w-3.5" />
                                        READY TO PAIR
                                    </Badge>
                                )}
                            </div>
                        </div>

                        {qrStatus === 'connected' ? (
                            <div className="p-6 rounded-2xl bg-green-500/10 border border-green-500/30 flex flex-col md:flex-row items-center justify-between gap-6">
                                <div className="space-y-2 text-center md:text-left">
                                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-green-600 text-white text-xs font-black uppercase tracking-wider">
                                        <CheckCircle className="h-4 w-4" /> Device Linked & Active
                                    </div>
                                    <h3 className="text-2xl font-black text-foreground">{connectedPhone}</h3>
                                    <p className="text-xs text-muted-foreground font-medium">
                                        Connected session active. Incoming WhatsApp messages on this number will automatically create Leads & comments.
                                    </p>
                                    {connectedAt && (
                                        <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-mono">
                                            Linked on: {connectedAt}
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-col gap-2 shrink-0">
                                    <Button
                                        variant="destructive"
                                        onClick={handleDisconnectDevice}
                                        className="h-11 px-6 rounded-xl font-bold flex items-center gap-2"
                                    >
                                        <Unlink className="h-4 w-4" />
                                        Unlink WhatsApp Device
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                                {/* QR Display */}
                                <div className="flex flex-col items-center justify-center p-6 bg-muted/20 border rounded-2xl space-y-4">
                                    <div className="relative p-4 bg-white rounded-2xl shadow-xl border border-muted">
                                        <div className="bg-white p-2 rounded-xl shadow-inner border inline-block mx-auto relative overflow-hidden group">
                                            {qrStatus === 'qr_ready' && qrCodeDataURI ? (
                                                <img
                                                    src={qrCodeDataURI}
                                                    alt="WhatsApp QR Code"
                                                    className={`w-48 h-48 object-contain transition-all duration-300 ${refreshingQr ? 'opacity-20 scale-95 blur-sm' : 'opacity-100 scale-100'}`}
                                                />
                                            ) : (qrStatus as string) === 'connected' ? (
                                                <div className="w-48 h-48 flex flex-col items-center justify-center bg-emerald-50 text-emerald-600 rounded-lg">
                                                    <CheckCircle className="h-12 w-12 mb-2" />
                                                    <span className="font-bold text-sm">Linked Successfully</span>
                                                </div>
                                            ) : (
                                                <div className="w-48 h-48 flex flex-col items-center justify-center bg-muted/30 text-muted-foreground rounded-lg">
                                                    <Loader2 className="h-8 w-8 animate-spin mb-2" />
                                                    <span className="text-xs font-medium">Generating QR...</span>
                                                </div>
                                            )}
                                            
                                            {/* Blur Overlay during refresh */}
                                            {refreshingQr && (
                                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/40 backdrop-blur-sm z-10 rounded-xl">
                                                    <RefreshCw className="h-8 w-8 text-primary animate-spin" />
                                                    <span className="text-xs font-bold mt-2 text-primary">Refreshing...</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={handleRefreshQr}
                                            disabled={refreshingQr}
                                            className="rounded-xl text-xs font-bold"
                                        >
                                            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${refreshingQr ? 'animate-spin' : ''}`} />
                                            Refresh QR Code
                                        </Button>
                                        {(qrStatus as string) === 'connected' && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={handleSyncChats}
                                                disabled={syncingChats}
                                                className="rounded-xl text-xs font-bold border-emerald-500/30 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                                            >
                                                <RefreshCw className={`mr-2 h-3.5 w-3.5 ${syncingChats ? 'animate-spin' : ''}`} />
                                                {syncingChats ? 'Syncing...' : 'Sync Recent Chats'}
                                            </Button>
                                        )}
                                    </div>
                                </div>

                                {/* Scan Instructions */}
                                <div className="space-y-6">
                                    <div className="space-y-3">
                                        <h4 className="text-sm font-black uppercase tracking-wider text-muted-foreground">How to Connect:</h4>
                                        <ol className="space-y-2 text-xs font-semibold text-foreground/80 list-decimal list-inside leading-relaxed">
                                            <li>Open <span className="font-bold text-green-600">WhatsApp</span> on your phone.</li>
                                            <li>Tap <span className="font-bold">Menu (⋮)</span> on Android or <span className="font-bold">Settings</span> on iPhone.</li>
                                            <li>Select <span className="font-bold">Linked Devices</span> and tap <span className="font-bold">Link a Device</span>.</li>
                                            <li>Point your phone camera at the QR code on the left to scan.</li>
                                        </ol>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Webhook Configuration Card */}
                <div className="p-5 rounded-2xl border bg-card space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 text-primary font-bold text-sm">
                        <Smartphone className="h-4 w-4" />
                        <span>WEBHOOK CALLBACK CONFIGURATION</span>
                    </div>

                    <div className="space-y-2">
                        <Label className="text-xs font-black uppercase tracking-widest text-muted-foreground">Webhook Callback URL</Label>
                        <div className="flex gap-2">
                            <Input
                                value={webhookUrl}
                                readOnly
                                className="h-11 rounded-xl bg-muted/30 font-mono text-xs border-muted-foreground/20"
                            />
                            <Button
                                variant="outline"
                                onClick={handleCopyWebhook}
                                className="h-11 px-4 rounded-xl font-bold flex items-center gap-2 shrink-0"
                            >
                                {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                                {copied ? 'Copied' : 'Copy URL'}
                            </Button>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                            Use this Webhook URL in Meta Developer Portal (or UltraMsg / Wati / Twilio / Custom gateway).
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="webhookVerifyToken" className="text-xs font-black uppercase tracking-widest text-muted-foreground">Webhook Verification Token</Label>
                        <Input
                            id="webhookVerifyToken"
                            value={formData.webhookVerifyToken || 'nexcrm_wa_secret'}
                            onChange={handleChange}
                            placeholder="nexcrm_wa_secret"
                            className="h-11 rounded-xl border-muted-foreground/20 font-mono"
                        />
                    </div>
                </div>

                {/* META CLOUD API SECTION */}
                {connectionMode === 'cloud_api' && (
                    <div className="p-5 rounded-2xl border bg-card space-y-4 shadow-sm">
                        <div className="flex items-center gap-2 text-green-600 font-bold text-sm">
                            <MessageSquare className="h-4 w-4" />
                            <span>META CLOUD API CREDENTIALS</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label htmlFor="phoneNumberId" className="text-xs font-black uppercase tracking-widest text-muted-foreground">Phone Number ID</Label>
                                <Input
                                    id="phoneNumberId"
                                    value={formData.phoneNumberId || ''}
                                    onChange={handleChange}
                                    placeholder="e.g. 106342888888888"
                                    className="h-11 rounded-xl border-muted-foreground/20"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="businessAccountId" className="text-xs font-black uppercase tracking-widest text-muted-foreground">Business Account ID</Label>
                                <Input
                                    id="businessAccountId"
                                    value={formData.businessAccountId || ''}
                                    onChange={handleChange}
                                    placeholder="e.g. 104555555555555"
                                    className="h-11 rounded-xl border-muted-foreground/20"
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="accessToken" className="text-xs font-black uppercase tracking-widest text-muted-foreground">Permanent Access Token</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="accessToken"
                                    type={showToken ? "text" : "password"}
                                    value={formData.accessToken || ''}
                                    onChange={handleChange}
                                    placeholder="EAAG..."
                                    className="h-11 rounded-xl border-muted-foreground/20"
                                />
                                <Button variant="outline" size="icon" className="h-11 w-11 rounded-xl shrink-0" onClick={() => setShowToken(!showToken)}>
                                    {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </Button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Save Settings Button */}
                <div>
                    <Button
                        className="h-12 w-full rounded-xl bg-green-600 hover:bg-green-700 text-white font-black hover:scale-[1.01] active:scale-[0.99] transition-all shadow-lg border-none"
                        onClick={() => onSave(formData)}
                        disabled={saving}
                    >
                        {saving ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Save className="mr-2 h-5 w-5" />}
                        {saving ? 'SAVING WHATSAPP SETTINGS...' : 'SAVE WHATSAPP CONFIGURATION'}
                    </Button>
                </div>

                {/* Simulator Card */}
                <div className="p-5 rounded-2xl border border-green-500/30 bg-green-500/5 space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-green-700 dark:text-green-400 font-black text-xs uppercase tracking-wider">
                            <Send className="h-4 w-4" />
                            <span>TEST WHATSAPP LEAD INGESTION SIMULATION</span>
                        </div>
                        <Badge variant="outline" className="border-green-600/40 text-green-700 bg-green-50 dark:bg-green-950/40">
                            TESTER
                        </Badge>
                    </div>

                    <p className="text-xs text-muted-foreground">
                        Simulate an incoming WhatsApp message payload to test automatic Lead creation & comment logging.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <Label className="text-[11px] font-bold">Phone Number</Label>
                            <Input
                                value={testPhone}
                                onChange={(e) => setTestPhone(e.target.value)}
                                placeholder="919876543210"
                                className="h-10 text-xs rounded-lg"
                            />
                        </div>
                        <div>
                            <Label className="text-[11px] font-bold">Sender Name</Label>
                            <Input
                                value={testName}
                                onChange={(e) => setTestName(e.target.value)}
                                placeholder="Rohan Sharma"
                                className="h-10 text-xs rounded-lg"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <Label className="text-[11px] font-bold">Incoming WhatsApp Message</Label>
                            <Input
                                value={testMessage}
                                onChange={(e) => setTestMessage(e.target.value)}
                                placeholder="Hello! I want CRM details."
                                className="h-10 text-xs rounded-lg"
                            />
                        </div>
                        <div>
                            <Label className="text-[11px] font-bold">Notes / Comments</Label>
                            <Input
                                value={testNotes}
                                onChange={(e) => setTestNotes(e.target.value)}
                                placeholder="Client requested pricing sheet"
                                className="h-10 text-xs rounded-lg"
                            />
                        </div>
                    </div>

                    <Button
                        onClick={handleRunTestWebhook}
                        disabled={testingWebhook}
                        variant="outline"
                        className="w-full h-11 rounded-xl border-green-600/40 text-green-700 dark:text-green-400 hover:bg-green-600 hover:text-white font-bold transition-all"
                    >
                        {testingWebhook ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                        {testingWebhook ? 'PROCESSING SIMULATION...' : 'TRIGGER TEST INCOMING WHATSAPP MESSAGE'}
                    </Button>
                </div>
            </CardContent>
        </Card>
    )
}

function AIConfigTab({ data, onSave, saving }: any) {
    const [formData, setFormData] = useState(data || { gemini: '', openai: '' })
    const [showGemini, setShowGemini] = useState(false)
    const [showOpenAI, setShowOpenAI] = useState(false)
    const [testingAI, setTestingAI] = useState(false)
    const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)

    useEffect(() => { if (data) setFormData(data) }, [data])

    const handleChange = (e: any) => {
        setFormData({ ...formData, [e.target.id]: e.target.value })
    }

    const testGeminiKey = async () => {
        if (!formData.gemini) {
            setTestResult({ success: false, message: 'Please enter a Gemini API key first.' })
            return
        }
        setTestingAI(true)
        setTestResult(null)
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${formData.gemini}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: 'Say "API Connected Successfully" in exactly those words.' }] }],
                        generationConfig: { maxOutputTokens: 50 }
                    })
                }
            )
            if (res.ok) {
                setTestResult({ success: true, message: '✅ Gemini API key is valid and working!' })
            } else {
                const err = await res.json().catch(() => ({}))
                setTestResult({ success: false, message: `❌ Invalid key: ${err?.error?.message || 'Unknown error'}` })
            }
        } catch (err: any) {
            setTestResult({ success: false, message: `❌ Connection failed: ${err.message}` })
        } finally {
            setTestingAI(false)
        }
    }

    const testOpenAIKey = async () => {
        if (!formData.openai) {
            setTestResult({ success: false, message: 'Please enter an OpenAI API key first.' })
            return
        }
        setTestingAI(true)
        setTestResult(null)
        try {
            const res = await api.post('/settings/test-openai', { apiKey: formData.openai })
            if (res.data.success) {
                setTestResult({ success: true, message: res.data.message })
            } else {
                setTestResult({ success: false, message: res.data.message })
            }
        } catch (err: any) {
            setTestResult({
                success: false,
                message: `❌ Connection failed: ${err.response?.data?.message || err.message}`
            })
        } finally {
            setTestingAI(false)
        }
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/25">
                        <Brain className="h-5 w-5 text-white" />
                    </div>
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            AI Configuration
                            <span className="text-[10px] font-medium bg-gradient-to-r from-violet-500 to-indigo-500 text-white px-2 py-0.5 rounded-full uppercase tracking-wider">Beta</span>
                        </CardTitle>
                        <CardDescription>Configure AI API keys for the AI Assistant feature</CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-6">
                {testResult && (
                    <Alert variant={testResult.success ? "default" : "destructive"} className={testResult.success ? "border-green-500 text-green-700 bg-green-50" : ""}>
                        {testResult.success ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                        <AlertTitle>{testResult.success ? "Connection Successful" : "Connection Failed"}</AlertTitle>
                        <AlertDescription>{testResult.message}</AlertDescription>
                    </Alert>
                )}

                {/* Gemini API Key */}
                <div className="space-y-4 p-4 rounded-xl border bg-gradient-to-br from-violet-50/50 to-indigo-50/50 dark:from-violet-950/20 dark:to-indigo-950/20">
                    <div className="flex items-center justify-between">
                        <h3 className="font-semibold flex items-center gap-2">
                            <Sparkles className="h-4 w-4 text-violet-500" />
                            Google Gemini API
                        </h3>
                        <a
                            href="https://aistudio.google.com/apikey"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary hover:underline flex items-center gap-1"
                        >
                            Get Free API Key <ExternalLink className="h-3 w-3" />
                        </a>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="gemini">API Key</Label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    id="gemini"
                                    value={formData.gemini || ''}
                                    onChange={handleChange}
                                    type={showGemini ? 'text' : 'password'}
                                    placeholder="AIzaSy..."
                                    className="pl-10"
                                />
                            </div>
                            <Button variant="outline" size="icon" onClick={() => setShowGemini(!showGemini)}>
                                {showGemini ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </Button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            Powers the AI Assistant. Get a free key from{' '}
                            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                                Google AI Studio
                            </a>
                        </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={testGeminiKey} disabled={testingAI || !formData.gemini}>
                        {testingAI ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Sparkles className="mr-2 h-3 w-3" />}
                        {testingAI ? 'Testing...' : 'Test Connection'}
                    </Button>
                </div>

                {/* OpenAI API Key */}
                <div className="space-y-4 p-4 rounded-xl border bg-gradient-to-br from-violet-50/50 to-indigo-50/50 dark:from-violet-950/20 dark:to-indigo-950/20">
                    <div className="flex items-center justify-between">
                        <h3 className="font-semibold flex items-center gap-2">
                            <Sparkles className="h-4 w-4 text-violet-500" />
                            OpenAI API
                        </h3>
                        <a
                            href="https://platform.openai.com/api-keys"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary hover:underline flex items-center gap-1"
                        >
                            Get API Key <ExternalLink className="h-3 w-3" />
                        </a>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="openai">API Key</Label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    id="openai"
                                    value={formData.openai || ''}
                                    onChange={handleChange}
                                    type={showOpenAI ? 'text' : 'password'}
                                    placeholder="sk-..."
                                    className="pl-10"
                                />
                            </div>
                            <Button variant="outline" size="icon" onClick={() => setShowOpenAI(!showOpenAI)}>
                                {showOpenAI ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </Button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            Alternative engine for AI Assistant. Get a key from{' '}
                            <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">
                                OpenAI Platform
                            </a>
                        </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={testOpenAIKey} disabled={testingAI || !formData.openai}>
                        {testingAI ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Sparkles className="mr-2 h-3 w-3" />}
                        {testingAI ? 'Testing...' : 'Test Connection'}
                    </Button>
                </div>

                {/* How it works */}
                <div className="rounded-xl border p-4 bg-muted/30">
                    <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                        <Brain className="h-4 w-4 text-primary" /> How AI Assistant Works
                    </h4>
                    <ul className="text-xs text-muted-foreground space-y-1.5">
                        <li>• AI reads your entire CRM data (projects, clients, invoices, tasks, leads, etc.)</li>
                        <li>• You ask questions in Hindi, English, or Hinglish</li>
                        <li>• AI gives you actionable business insights and recommendations</li>
                        <li>• Only Admin & Owner can access the AI Assistant</li>
                        <li>• Your data stays secure — it's only sent to the AI during your conversation</li>
                    </ul>
                </div>

                <Button className="w-full" onClick={() => onSave(formData)} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? 'Saving...' : 'Save AI Configuration'}
                </Button>
            </CardContent>
        </Card>
    )
}

function AttendanceSettingsTab({ data, onSave, saving }: any) {
    const [formData, setFormData] = useState({
        standardShiftHours: data?.standardShiftHours ?? 9.0,
        lunchBreakHours: data?.lunchBreakHours ?? 1.0,
        halfDayThresholdHours: data?.halfDayThresholdHours ?? 4.5,
        gracePeriodMinutes: data?.gracePeriodMinutes ?? 15,
        shiftStartTime: data?.shiftStartTime || '09:30',
        shiftEndTime: data?.shiftEndTime || '18:30',
    })

    useEffect(() => {
        if (data) {
            setFormData({
                standardShiftHours: data.standardShiftHours ?? 9.0,
                lunchBreakHours: data.lunchBreakHours ?? 1.0,
                halfDayThresholdHours: data.halfDayThresholdHours ?? 4.5,
                gracePeriodMinutes: data.gracePeriodMinutes ?? 15,
                shiftStartTime: data.shiftStartTime || '09:30',
                shiftEndTime: data.shiftEndTime || '18:30',
            })
        }
    }, [data])

    const handleChange = (e: any) => {
        const { id, value, type } = e.target
        setFormData((prev: any) => ({
            ...prev,
            [id]: type === 'number' ? parseFloat(value) || 0 : value
        }))
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Clock className="h-5 w-5 text-primary" />
                    Attendance & Shift Settings
                </CardTitle>
                <CardDescription>
                    Configure standard daily working hours, lunch break durations, and shift timings for your organization.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                {/* Live Preview Cards */}
                <div className="space-y-2">
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Live Preview (Employee View)
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="bg-gradient-to-br from-blue-500/10 via-blue-500/5 to-transparent border border-blue-500/20 rounded-2xl p-4 flex items-center gap-4 shadow-sm">
                            <div className="bg-blue-500 rounded-2xl p-3 text-white shadow-lg shadow-blue-500/30">
                                <Clock className="h-6 w-6" />
                            </div>
                            <div>
                                <p className="text-xs font-medium text-muted-foreground">Standard Shift</p>
                                <p className="text-xl sm:text-2xl font-black text-foreground">
                                    {(Number(formData.standardShiftHours) || 0).toFixed(1)} Hours
                                </p>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                    {formData.shiftStartTime} to {formData.shiftEndTime}
                                </p>
                            </div>
                        </div>

                        <div className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/20 rounded-2xl p-4 flex items-center gap-4 shadow-sm">
                            <div className="bg-amber-500 rounded-2xl p-3 text-white shadow-lg shadow-amber-500/30">
                                <Coffee className="h-6 w-6" />
                            </div>
                            <div>
                                <p className="text-xs font-medium text-muted-foreground">Lunch Break</p>
                                <p className="text-xl sm:text-2xl font-black text-foreground">
                                    {(Number(formData.lunchBreakHours) || 0).toFixed(1)} Hour{Number(formData.lunchBreakHours) !== 1 ? 's' : ''}
                                </p>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                    Grace Period: {formData.gracePeriodMinutes} mins
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Form Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t">
                    <div className="space-y-2">
                        <Label htmlFor="standardShiftHours">Standard Shift Duration (Hours)</Label>
                        <Input
                            id="standardShiftHours"
                            type="number"
                            step="0.5"
                            min="1"
                            max="24"
                            value={formData.standardShiftHours}
                            onChange={handleChange}
                            placeholder="9.0"
                        />
                        <p className="text-xs text-muted-foreground">
                            Expected full-day working hours for team members (e.g. 9.0, 8.5, 8.0).
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="lunchBreakHours">Lunch / Break Duration (Hours)</Label>
                        <Input
                            id="lunchBreakHours"
                            type="number"
                            step="0.25"
                            min="0"
                            max="5"
                            value={formData.lunchBreakHours}
                            onChange={handleChange}
                            placeholder="1.0"
                        />
                        <p className="text-xs text-muted-foreground">
                            Total allowed daily lunch / tea break time (e.g. 1.0 = 60 mins, 0.75 = 45 mins).
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="halfDayThresholdHours">Half-Day Threshold (Minimum Hours)</Label>
                        <Input
                            id="halfDayThresholdHours"
                            type="number"
                            step="0.5"
                            min="1"
                            max="12"
                            value={formData.halfDayThresholdHours}
                            onChange={handleChange}
                            placeholder="4.5"
                        />
                        <p className="text-xs text-muted-foreground">
                            Work hours below this threshold will automatically be marked as Half-Day on checkout.
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="gracePeriodMinutes">Late Check-In Grace Period (Minutes)</Label>
                        <Input
                            id="gracePeriodMinutes"
                            type="number"
                            step="5"
                            min="0"
                            max="120"
                            value={formData.gracePeriodMinutes}
                            onChange={handleChange}
                            placeholder="15"
                        />
                        <p className="text-xs text-muted-foreground">
                            Allowed buffer time after shift start before marking attendance as late.
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="shiftStartTime">Shift Start Time</Label>
                        <Input
                            id="shiftStartTime"
                            type="time"
                            value={formData.shiftStartTime}
                            onChange={handleChange}
                        />
                        <p className="text-xs text-muted-foreground">
                            Official company office start timing (e.g., 09:30 AM).
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="shiftEndTime">Shift End Time</Label>
                        <Input
                            id="shiftEndTime"
                            type="time"
                            value={formData.shiftEndTime}
                            onChange={handleChange}
                        />
                        <p className="text-xs text-muted-foreground">
                            Official company office wrap-up timing (e.g., 06:30 PM).
                        </p>
                    </div>
                </div>

                <Button className="w-full sm:w-auto" onClick={() => onSave(formData)} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? 'Saving...' : 'Save Shift Settings'}
                </Button>
            </CardContent>
        </Card>
    )
}



export default SettingsPage

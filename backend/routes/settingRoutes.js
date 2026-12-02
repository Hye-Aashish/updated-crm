const express = require('express');
const router = express.Router();
const Setting = require('../models/Setting');
const { protect, authorize, clearPermissionCache } = require('../middleware/authMiddleware');
const { encryptSecret, decryptSecret } = require('../utils/securityHelpers');

const defaultRoles = [
    {
        name: 'admin', label: 'Administrator',
        permissions: {
            // Executive
            dashboard: { view: true, view_revenue: true, view_stats: true },
            calendar: { view: true, create: true, edit: true, delete: true },
            sales_dashboard: { view: true, view_revenue: true, view_team_stats: true },
            user_tracker: { view: true, manage: true },
            screen_monitoring: { view: true, view_history: true, delete_logs: true, realtime_watch: true },
            
            // Work & Clients
            clients: { view: true, create: true, edit: true, delete: true },
            client_forms: { view: true, create: true, edit: true, delete: true },
            projects: { view: true, create: true, edit: true, delete: true, view_budget: true, manage_team: true },
            products: { view: true, create: true, edit: true, delete: true },
            tasks: { view: true, create: true, edit: true, delete: true, assign_others: true, change_priority: true },
            my_day: { view: true, manage: true },
            templates: { view: true, create: true, edit: true, delete: true },

            // Sales & Pipeline
            leads: { view: true, create: true, edit: true, delete: true, claim: true, change_stage: true, transfer: true },
            leads_form: { view: true, create: true, edit: true, delete: true },
            sales_automations: { view: true, create: true, edit: true, delete: true },
            contracts: { view: true, create: true, edit: true, delete: true, download: true },
            quotations: { view: true, create: true, edit: true, delete: true },
            campaigns: { view: true, create: true, edit: true, delete: true, send: true },

            // Financial Hub
            invoices: { view: true, create: true, edit: true, delete: true, mark_paid: true, send_whatsapp: true, send_email: true },
            credit_notes: { view: true, create: true, edit: true, delete: true },
            vendor_bills: { view: true, create: true, edit: true, delete: true, mark_paid: true },
            gst_reports: { view: true, export: true },
            profitability: { view: true, export: true },
            retainers: { view: true, create: true, edit: true, delete: true },
            expenses: { view: true, create: true, edit: true, delete: true },
            payroll: { view: true, manage: true, generate_slips: true, set_salaries: true },
            billing_settings: { view: true, edit: true },

            // Operations & Assets
            amc: { view: true, create: true, edit: true, delete: true },
            domains: { view: true, create: true, edit: true, delete: true },
            hosting: { view: true, create: true, edit: true, delete: true },
            expiry_alerts: { view: true, manage: true },

            // Team & HR
            team: { view: true, create: true, edit: true, delete: true },
            attendance: { view: true, manage: true, manage_all: true, edit_logs: true, approve_leaves: true },
            time_tracking: { view: true, manage: true, manage_all: true, edit_entries: true },
            capacity_planning: { view: true, manage: true },
            approvals: { view: true, approve: true, reject: true },
            offer_letters: { view: true, create: true, edit: true, delete: true, download: true },
            goals: { view: true, create: true, edit: true, delete: true },

            // Communications
            tickets: { view: true, create: true, edit: true, delete: true },
            project_chat: { view: true, message: true, view_others: true },
            chat: { view: true, reply: true, delete_history: true },

            // System & Intelligence
            reports: { view: true, export: true, view_financial_reports: true },
            knowledge_base: { view: true, create: true, edit: true, delete: true },
            files: { view: true, upload: true, delete: true, download: true },
            ai_assistant: { use: true, manage_keys: true, view_logs: true },
            settings: { view: true, edit: true, edit_profile: true, edit_smtp: true, edit_api: true, manage_billing: true },
            roles: { view: true, create: true, edit: true, delete: true },
            work_audit: { view: true }
        }
    },
    {
        name: 'pm', label: 'Project Manager',
        permissions: {
            dashboard: { view: true, view_revenue: false, view_stats: true },
            calendar: { view: true, create: true, edit: true, delete: false },
            sales_dashboard: { view: false },
            user_tracker: { view: true, manage: false },
            screen_monitoring: { view: false },
            clients: { view: true, create: true, edit: true, delete: false },
            client_forms: { view: true, create: true, edit: true, delete: false },
            projects: { view: true, create: true, edit: true, delete: false, view_budget: true, manage_team: true },
            products: { view: true, create: false, edit: false, delete: false },
            tasks: { view: true, create: true, edit: true, delete: true, assign_others: true, change_priority: true },
            my_day: { view: true, manage: true },
            templates: { view: true, create: true, edit: false, delete: false },
            leads: { view: true, create: true, edit: true, delete: false, claim: true, change_stage: true, transfer: false },
            leads_form: { view: true, create: false, edit: false, delete: false },
            sales_automations: { view: false },
            contracts: { view: true, create: false, edit: false, delete: false, download: true },
            quotations: { view: true, create: true, edit: true, delete: false },
            campaigns: { view: false },
            invoices: { view: true, create: true, edit: true, delete: false, mark_paid: false, send_whatsapp: true, send_email: true },
            credit_notes: { view: false },
            vendor_bills: { view: false },
            gst_reports: { view: false },
            expenses: { view: true, create: true, edit: true, delete: false },
            payroll: { view: false, manage: false },
            billing_settings: { view: false, edit: false },
            amc: { view: true, create: true, edit: true, delete: false },
            domains: { view: true, create: false, edit: false, delete: false },
            hosting: { view: true, create: false, edit: false, delete: false },
            expiry_alerts: { view: true, manage: false },
            team: { view: true, create: false, edit: false, delete: false },
            attendance: { view: true, manage: false, manage_all: false, edit_logs: false, approve_leaves: false },
            time_tracking: { view: true, manage: true, manage_all: false, edit_entries: false },
            capacity_planning: { view: true, manage: true },
            approvals: { view: true, approve: true, reject: true },
            offer_letters: { view: false },
            goals: { view: true, create: true, edit: true, delete: false },
            tickets: { view: true, create: true, edit: true, delete: false },
            project_chat: { view: true, message: true, view_others: true },
            chat: { view: true, reply: true },
            reports: { view: true, export: true },
            files: { view: true, upload: true, delete: false, download: true },
            ai_assistant: { use: true, manage_keys: false },
            settings: { view: true, edit: false },
            roles: { view: false }
        }
    },
    {
        name: 'developer', label: 'Developer',
        permissions: {
            dashboard: { view: true, view_revenue: false, view_stats: false },
            calendar: { view: true, create: true, edit: true, delete: false },
            sales_dashboard: { view: false },
            user_tracker: { view: false },
            screen_monitoring: { view: false },
            clients: { view: true, create: false, edit: false, delete: false },
            projects: { view: true, create: false, edit: false, delete: false, view_budget: false, manage_team: false },
            products: { view: true, create: false, edit: false, delete: false },
            tasks: { view: true, create: true, edit: true, delete: false, assign_others: false, change_priority: false },
            my_day: { view: true, manage: true },
            templates: { view: false },
            leads: { view: false },
            leads_form: { view: false },
            sales_automations: { view: false },
            contracts: { view: false },
            quotations: { view: false },
            campaigns: { view: false },
            invoices: { view: false },
            credit_notes: { view: false },
            vendor_bills: { view: false },
            gst_reports: { view: false },
            expenses: { view: true, create: true, edit: false, delete: false },
            payroll: { view: true, manage: false },
            billing_settings: { view: false },
            amc: { view: false },
            domains: { view: false },
            hosting: { view: false },
            expiry_alerts: { view: false },
            team: { view: true, create: false, edit: false, delete: false },
            attendance: { view: true, manage: false },
            time_tracking: { view: true, manage: false },
            capacity_planning: { view: false },
            approvals: { view: false },
            offer_letters: { view: false },
            goals: { view: true, create: false, edit: false, delete: false },
            tickets: { view: true, create: true, edit: true, delete: false },
            project_chat: { view: true, message: true },
            chat: { view: true, reply: true },
            reports: { view: false },
            files: { view: true, upload: true, delete: false, download: true },
            ai_assistant: { use: true, manage_keys: false },
            settings: { view: false },
            roles: { view: false }
        }
    },
    {
        name: 'employee', label: 'Employee',
        permissions: {
            dashboard: { view: true },
            calendar: { view: true, create: true, edit: true, delete: false },
            sales_dashboard: { view: false },
            user_tracker: { view: false },
            screen_monitoring: { view: false },
            clients: { view: true, create: false, edit: false, delete: false },
            projects: { view: true, create: false, edit: false, delete: false },
            products: { view: false },
            tasks: { view: true, create: true, edit: true, delete: false },
            my_day: { view: true, manage: true },
            templates: { view: false },
            leads: { view: false },
            leads_form: { view: false },
            sales_automations: { view: false },
            contracts: { view: false },
            quotations: { view: true, create: true, edit: false, delete: false },
            campaigns: { view: false },
            invoices: { view: false },
            credit_notes: { view: false },
            vendor_bills: { view: false },
            gst_reports: { view: false },
            expenses: { view: true, create: true, edit: false, delete: false },
            payroll: { view: true, manage: false },
            billing_settings: { view: false },
            amc: { view: false },
            domains: { view: false },
            hosting: { view: false },
            expiry_alerts: { view: false },
            team: { view: false },
            attendance: { view: true, manage: false },
            time_tracking: { view: true, manage: false },
            capacity_planning: { view: false },
            approvals: { view: false },
            offer_letters: { view: false },
            goals: { view: false },
            tickets: { view: true, create: true, edit: true, delete: false },
            project_chat: { view: true, message: true },
            chat: { view: true, reply: true },
            reports: { view: false },
            files: { view: true, upload: true, delete: false },
            ai_assistant: { use: false },
            settings: { view: false },
            roles: { view: false }
        }
    },
    {
        name: 'client', label: 'Client',
        permissions: {
            dashboard: { view: true },
            calendar: { view: false },
            sales_dashboard: { view: false },
            user_tracker: { view: false },
            screen_monitoring: { view: false },
            clients: { view: false },
            projects: { view: true, create: false, edit: false, delete: false },
            products: { view: false },
            tasks: { view: true, create: false, edit: false, delete: false },
            my_day: { view: false },
            templates: { view: false },
            leads: { view: false },
            leads_form: { view: false },
            sales_automations: { view: false },
            contracts: { view: false },
            quotations: { view: false },
            campaigns: { view: false },
            invoices: { view: true, create: false, edit: false, delete: false },
            credit_notes: { view: false },
            vendor_bills: { view: false },
            gst_reports: { view: false },
            expenses: { view: false },
            payroll: { view: false },
            billing_settings: { view: false },
            amc: { view: false },
            domains: { view: false },
            hosting: { view: false },
            expiry_alerts: { view: false },
            team: { view: false },
            attendance: { view: false },
            time_tracking: { view: false },
            capacity_planning: { view: false },
            approvals: { view: false },
            offer_letters: { view: false },
            goals: { view: false },
            tickets: { view: true, create: true, edit: false, delete: false },
            project_chat: { view: true, message: true },
            chat: { view: true, reply: true },
            reports: { view: false },
            files: { view: true, upload: true, delete: false },
            ai_assistant: { use: false },
            settings: { view: true },
            roles: { view: false }
        }
    },
    {
        name: 'sales', label: 'Sales Agent',
        permissions: {
            dashboard: { view: true, view_revenue: true, view_stats: true },
            calendar: { view: true, create: true, edit: true, delete: false },
            sales_dashboard: { view: true, view_revenue: true, view_team_stats: true },
            user_tracker: { view: false },
            screen_monitoring: { view: false },
            clients: { view: true, create: true, edit: true, delete: false },
            projects: { view: false },
            products: { view: true, create: false, edit: false, delete: false },
            tasks: { view: true, create: true, edit: true, delete: false },
            my_day: { view: true, manage: true },
            templates: { view: false },
            leads: { view: true, create: true, edit: true, delete: false, claim: true, change_stage: true, transfer: true },
            leads_form: { view: true, create: true, edit: true, delete: false },
            sales_automations: { view: true, create: true, edit: true, delete: false },
            contracts: { view: true, create: true, edit: true, delete: false, download: true },
            quotations: { view: true, create: true, edit: true, delete: false },
            campaigns: { view: true, create: true, edit: true, delete: false, send: true },
            invoices: { view: true, create: true, edit: false, delete: false, mark_paid: false, send_whatsapp: true, send_email: true },
            credit_notes: { view: false },
            vendor_bills: { view: false },
            gst_reports: { view: false },
            expenses: { view: true, create: true, edit: false, delete: false },
            payroll: { view: true, manage: false },
            billing_settings: { view: false },
            amc: { view: true, create: true, edit: false, delete: false },
            domains: { view: true, create: true, edit: false, delete: false },
            hosting: { view: true, create: true, edit: false, delete: false },
            expiry_alerts: { view: true, manage: false },
            team: { view: false },
            attendance: { view: true, manage: false },
            time_tracking: { view: true, manage: false },
            capacity_planning: { view: false },
            approvals: { view: false },
            offer_letters: { view: false },
            goals: { view: true, create: false, edit: false, delete: false },
            tickets: { view: true, create: true, edit: false, delete: false },
            project_chat: { view: false },
            chat: { view: true, reply: true },
            reports: { view: true, export: true },
            files: { view: true, upload: true, delete: false, download: true },
            ai_assistant: { use: true },
            settings: { view: false },
            roles: { view: false }
        }
    }
];

// Get Public Branding Settings (No auth required)
router.get('/public', async (req, res) => {
    try {
        const settings = await Setting.findOne({ type: 'general' });
        if (!settings) return res.json({ companyProfile: {}, billing: {} });

        const safeObj = {
            companyProfile: settings.companyProfile || {},
            billing: {
                invoicePhone: settings.billing?.invoicePhone,
                invoiceEmail: settings.billing?.invoiceEmail,
                invoiceWebsite: settings.billing?.invoiceWebsite,
                invoiceFooterHeading: settings.billing?.invoiceFooterHeading,
                termsAndConditions: settings.billing?.termsAndConditions,
                bankDetails: settings.billing?.bankDetails,
                taxRate: settings.billing?.taxRate,
                invoiceLogo: settings.billing?.invoiceLogo,
            }
        };
        res.json(safeObj);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Get Settings (Create if not exists)
router.get('/', protect, async (req, res) => {
    try {
        let settings = await Setting.findOne({ type: 'general' });
        let isModified = false;
        if (!settings) {
            settings = new Setting({ type: 'general', roles: defaultRoles });
            isModified = true;
        } else if (!settings.roles || settings.roles.length === 0) {
            settings.roles = defaultRoles;
            isModified = true;
        }

        if (!settings.attendance || !settings.attendance.standardShiftHours) {
            settings.attendance = {
                standardShiftHours: 9.0,
                lunchBreakHours: 1.0,
                halfDayThresholdHours: 4.5,
                gracePeriodMinutes: 15,
                shiftStartTime: '09:30',
                shiftEndTime: '18:30'
            };
            isModified = true;
        }

        if (isModified) {
            await settings.save();
        }

        const userRole = req.user.role;
        if (userRole === 'admin' || userRole === 'owner') {
            const adminSettings = settings.toObject();
            const gc = { ...(adminSettings.googleCalendar || {}) };
            if (!gc.clientId && process.env.GOOGLE_CLIENT_ID) {
                gc.clientId = process.env.GOOGLE_CLIENT_ID;
            }
            if (gc.clientSecret) {
                const rawSecret = decryptSecret(gc.clientSecret);
                gc.hasClientSecret = Boolean(rawSecret);
                gc.clientSecret = rawSecret ? '••••••••' : '';
            } else if (process.env.GOOGLE_CLIENT_SECRET) {
                gc.hasClientSecret = true;
                gc.clientSecret = '••••••••';
            }
            if (!gc.redirectUri && process.env.GOOGLE_REDIRECT_URI) {
                gc.redirectUri = process.env.GOOGLE_REDIRECT_URI;
            }
            adminSettings.googleCalendar = gc;
            return res.json(adminSettings);
        }

        // For non-admin, filter out ALL sensitive data
        const publicSettings = settings.toObject();

        // Remove all sensitive billing data
        if (publicSettings.billing) {
            delete publicSettings.billing.razorpaySecret;
            delete publicSettings.billing.razorpayKey;
            delete publicSettings.billing.cashfreeClientId;
            delete publicSettings.billing.cashfreeClientSecret;
            delete publicSettings.billing.cashfreeMode;
        }

        // Remove all sensitive email/SMTP data
        if (publicSettings.emailSettings) {
            delete publicSettings.emailSettings.pass;
            delete publicSettings.emailSettings.user;
            delete publicSettings.emailSettings.host;
            delete publicSettings.emailSettings.port;
        }

        // Remove sensitive credentials and API keys from non-admin view
        delete publicSettings.apiKeys;
        delete publicSettings.whatsappSettings;
        delete publicSettings.emailSettings;
        delete publicSettings.googleCalendar;
        if (publicSettings.billing) {
            delete publicSettings.billing.razorpayKey;
            delete publicSettings.billing.razorpaySecret;
            delete publicSettings.billing.cashfreeClientId;
            delete publicSettings.billing.cashfreeClientSecret;
        }

        // Return limited view (roles are kept for frontend sidebar permissions)
        res.json(publicSettings);

    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Update Settings (Admin Only)
router.put('/', protect, authorize('admin', 'owner'), async (req, res) => {
    try {
        let settings = await Setting.findOne({ type: 'general' });
        if (!settings) settings = new Setting({ type: 'general' });

        // Deep merge or overwrite sections with safety guards
        if (req.body.companyProfile) {
            const current = settings.companyProfile ? settings.companyProfile.toObject() : {};
            settings.companyProfile = { ...current, ...req.body.companyProfile };
        }
        if (req.body.billing) {
            const current = settings.billing ? settings.billing.toObject() : {};
            settings.billing = { ...current, ...req.body.billing };
        }
        if (req.body.notifications) {
            const current = settings.notifications ? settings.notifications.toObject() : {};
            settings.notifications = { ...current, ...req.body.notifications };
        }
        if (req.body.emailSettings) {
            const current = settings.emailSettings ? settings.emailSettings.toObject() : {};
            settings.emailSettings = { ...current, ...req.body.emailSettings };
        }
        if (req.body.roles) {
            settings.roles = req.body.roles;
        }
        if (req.body.dashboardLayouts) {
            settings.dashboardLayouts = req.body.dashboardLayouts;
            settings.markModified('dashboardLayouts');
        }
        if (req.body.payroll) {
            const current = settings.payroll ? settings.payroll.toObject() : {};
            settings.payroll = { ...current, ...req.body.payroll };
        }
        if (req.body.attendance) {
            const current = settings.attendance ? settings.attendance.toObject() : {};
            settings.attendance = { ...current, ...req.body.attendance };
        }
        if (req.body.apiKeys) {
            const current = settings.apiKeys ? settings.apiKeys.toObject() : {};
            settings.apiKeys = { ...current, ...req.body.apiKeys };
        }
        if (req.body.whatsappSettings) {
            const current = settings.whatsappSettings ? settings.whatsappSettings.toObject() : {};
            settings.whatsappSettings = { ...current, ...req.body.whatsappSettings };
        }
        if (req.body.googleCalendar) {
            const current = settings.googleCalendar ? settings.googleCalendar.toObject() : {};
            const incoming = { ...req.body.googleCalendar };
            if (incoming.clientSecret === '••••••••' || incoming.clientSecret === undefined || incoming.clientSecret === '') {
                incoming.clientSecret = current.clientSecret || '';
            } else {
                incoming.clientSecret = encryptSecret(String(incoming.clientSecret).trim());
            }
            if (Array.isArray(incoming.notifyAdminEmails)) {
                incoming.notifyAdminEmails = Array.from(
                    new Set(incoming.notifyAdminEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))
                );
            }
            if (Array.isArray(incoming.employeeNotificationRules)) {
                const allowedCats = new Set(['meetings', 'followups', 'projects', 'tasks', 'billing_assets']);
                const cleaned = new Map();
                incoming.employeeNotificationRules.forEach((rule) => {
                    const uid = String(rule?.userId || '').trim();
                    if (!uid) return;
                    const cats = Array.isArray(rule.categories)
                        ? Array.from(new Set(rule.categories.map((c) => String(c || '').trim()).filter((c) => allowedCats.has(c))))
                        : [];
                    cleaned.set(uid, {
                        userId: uid,
                        notifyAll: Boolean(rule.notifyAll),
                        categories: cats
                    });
                });
                incoming.employeeNotificationRules = Array.from(cleaned.values());
            }
            if (incoming.notifyAllEmployeesWithEmail !== undefined) {
                incoming.notifyAllEmployeesWithEmail = Boolean(incoming.notifyAllEmployeesWithEmail);
            }
            delete incoming.hasClientSecret;
            settings.googleCalendar = { ...current, ...incoming };
            settings.markModified('googleCalendar');
        }

        settings.updatedAt = Date.now();
        const updated = await settings.save();
        clearPermissionCache(); // Bust the cache so new permissions take effect immediately
        const updatedObj = updated.toObject();
        if (updatedObj.googleCalendar?.clientSecret) {
            updatedObj.googleCalendar.hasClientSecret = true;
            updatedObj.googleCalendar.clientSecret = '••••••••';
        }
        res.json(updatedObj);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Test SMTP Connection (Admin Only)
router.post('/test-smtp', protect, authorize('admin', 'owner'), async (req, res) => {
    const nodemailer = require('nodemailer');
    const { host, port, user, pass, secure, fromEmail } = req.body;

    try {
        const transporter = nodemailer.createTransport({
            host,
            port,
            secure, // true for 465, false for other ports
            auth: {
                user,
                pass
            },
            tls: {
                rejectUnauthorized: req.body.allowSelfSigned === true ? false : true
            }
        });

        // verify connection configuration
        await transporter.verify();

        // Try sending a test email if fromEmail is provided (optional but good for full test)
        if (fromEmail) {
            await transporter.sendMail({
                from: fromEmail,
                to: fromEmail, // Send to self
                subject: 'CRM SMTP Test',
                text: 'Your SMTP settings are working correctly!'
            });
        }

        res.json({ success: true, message: 'SMTP connection successful! Test email sent.' });
    } catch (error) {
        res.status(400).json({ success: false, message: 'SMTP Connection Failed: ' + error.message });
    }
});

// Test OpenAI Connection (Admin Only)
router.post('/test-openai', protect, authorize('admin', 'owner'), async (req, res) => {
    const { apiKey } = req.body;
    if (!apiKey) {
        return res.status(400).json({ success: false, message: 'OpenAI API key is required.' });
    }

    try {
        const response = await fetch(
            'https://api.openai.com/v1/chat/completions',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    messages: [{ role: 'user', content: 'Say "API Connected Successfully" in exactly those words.' }],
                    max_tokens: 50
                })
            }
        );

        if (response.ok) {
            res.json({ success: true, message: '✅ OpenAI API key is valid and working!' });
        } else {
            const err = await response.json().catch(() => ({}));
            res.status(400).json({
                success: false,
                message: `❌ Invalid key: ${err?.error?.message || 'Unknown error'}`
            });
        }
    } catch (error) {
        res.status(500).json({ success: false, message: '❌ Connection failed: ' + error.message });
    }
});

module.exports = router;

const Setting = require('../models/Setting');
const Client = require('../models/Client');
const Project = require('../models/Project');
const ProjectCheckpoint = require('../models/ProjectCheckpoint');
const ProjectFollowUp = require('../models/ProjectFollowUp');
const Task = require('../models/Task');
const Amc = require('../models/Amc');
const Domain = require('../models/Domain');
const Hosting = require('../models/Hosting');
const Invoice = require('../models/Invoice');
const CalendarEvent = require('../models/CalendarEvent');
const SalesMeeting = require('../models/SalesMeeting');
const Lead = require('../models/Lead');
const GoogleCalendarEventLink = require('../models/GoogleCalendarEventLink');
const { syncAndNotifyEvent, normalizeEmails } = require('./googleCalendarService');

const IST_OFFSET_MIN = 330; // +05:30

function isMidnightTimestamp(dt) {
    return (
        (dt.getUTCHours() === 0 && dt.getUTCMinutes() === 0 && dt.getUTCSeconds() === 0) ||
        (dt.getUTCHours() === 18 && dt.getUTCMinutes() === 30 && dt.getUTCSeconds() === 0) // Midnight IST in UTC
    );
}

/**
 * Converts a date (especially date-only values stored at midnight) into a sensible
 * working-hour start & end window in IST so Google Calendar popup & email reminders
 * fire at realistic business times (e.g., 9:30 AM for starts, 5:30 PM for deadlines).
 */
function buildWorkingHourWindow(dateInput, slotType = 'start', shiftStart = '09:30', shiftEnd = '18:30') {
    const raw = new Date(dateInput);
    if (Number.isNaN(raw.getTime())) return null;

    if (!isMidnightTimestamp(raw)) {
        const endAt = new Date(raw.getTime() + 60 * 60000);
        return { startAt: raw, endAt };
    }

    // Shift raw UTC date into IST date components
    const istMs = raw.getTime() + IST_OFFSET_MIN * 60000;
    const istDate = new Date(istMs);
    const y = istDate.getUTCFullYear();
    const m = istDate.getUTCMonth();
    const d = istDate.getUTCDate();

    const [sh, sm] = String(shiftStart || '09:30').split(':').map((n) => parseInt(n, 10) || 0);
    const [eh, em] = String(shiftEnd || '18:30').split(':').map((n) => parseInt(n, 10) || 0);

    if (slotType === 'end') {
        // 1-hour deadline window ending at shiftEnd (default 17:30 – 18:30 IST)
        const endUtcMs = Date.UTC(y, m, d, eh, em, 0, 0) - IST_OFFSET_MIN * 60000;
        const startUtcMs = endUtcMs - 60 * 60000;
        return { startAt: new Date(startUtcMs), endAt: new Date(endUtcMs) };
    }

    // 1-hour kickoff/milestone window starting at shiftStart (default 09:30 – 10:30 IST)
    const startUtcMs = Date.UTC(y, m, d, sh, sm, 0, 0) - IST_OFFSET_MIN * 60000;
    const endUtcMs = startUtcMs + 60 * 60000;
    return { startAt: new Date(startUtcMs), endAt: new Date(endUtcMs) };
}

async function getConfigSettings() {
    const settings = await Setting.findOne({ type: 'general' }).lean().catch(() => null);
    return {
        settings,
        gc: settings?.googleCalendar || {},
        shiftStart: settings?.attendance?.shiftStartTime || '09:30',
        shiftEnd: settings?.attendance?.shiftEndTime || '18:30'
    };
}

function extractProjectTeam(project) {
    if (!project) return { ownerId: '', attendeeIds: [] };
    const memberSet = new Set();
    const pushId = (v) => {
        if (!v) return;
        const s = typeof v === 'object' ? String(v._id || v.id || '') : String(v);
        if (s && /^[a-f0-9]{24}$/i.test(s)) memberSet.add(s);
    };
    pushId(project.pmId);
    (project.members || []).forEach(pushId);
    (project.developers || []).forEach(pushId);
    (project.designers || []).forEach(pushId);

    const ownerId = project.pmId ? String(project.pmId) : Array.from(memberSet)[0] || '';
    return { ownerId, attendeeIds: Array.from(memberSet) };
}

async function resolveClientName(clientId) {
    if (!clientId || !/^[a-f0-9]{24}$/i.test(String(clientId))) return '';
    const c = await Client.findById(clientId).select('company name').lean().catch(() => null);
    return c?.company || c?.name || '';
}

async function cancelLinkRecord(linkDoc, actorUser = null) {
    if (!linkDoc || linkDoc.status === 'cancelled') return;
    await syncAndNotifyEvent({
        kind: linkDoc.entityType,
        action: 'cancelled',
        recordId: linkDoc.entityId,
        slot: linkDoc.slot || 'main',
        title: linkDoc.title,
        description: linkDoc.description || '',
        startAt: linkDoc.startAt,
        endAt: linkDoc.endAt,
        attendeeIds: linkDoc.attendeeUserIds || [],
        externalEmails: linkDoc.attendeeEmails || [],
        existingGoogleWorkspaceEventId: linkDoc.googleWorkspaceEventId || '',
        actorUser
    }).catch(() => {});
}

// ── 1. PROJECTS (Start Date + End/Due Date + Active Milestones) ────────────────
async function syncProjectToGoogle(project, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!project) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncProjects === false) return;

    const projectId = String(project._id || project.id);
    const { ownerId, attendeeIds } = extractProjectTeam(project);
    const clientId = project.clientId ? String(project.clientId) : '';
    const clientName = await resolveClientName(clientId);
    const isCompleted = project.status === 'completed';

    // Project Start Date Event
    if (project.startDate) {
        const startWin = buildWorkingHourWindow(project.startDate, 'start', shiftStart, shiftEnd);
        if (startWin) {
            await syncAndNotifyEvent({
                kind: 'project_start',
                action,
                skipEmail,
                recordId: projectId,
                slot: 'start',
                linkUrl: `/projects/${projectId}`,
                statusOverride: isCompleted ? 'completed' : 'scheduled',
                title: `🚀 Project Start: ${project.name}`,
                description: [
                    project.description || '',
                    `Project Type: ${project.type || 'custom'} · Priority: ${project.priority || 'medium'}`,
                    clientName ? `Client: ${clientName}` : ''
                ].filter(Boolean).join('\n'),
                startAt: startWin.startAt,
                endAt: startWin.endAt,
                reminderMinutes: 60,
                ownerId,
                clientId,
                clientName,
                attendeeIds,
                actorUser
            }).catch((err) => console.error('[Project Start Sync]', err.message));
        }
    }

    // Project End / Deadline Event
    if (project.dueDate) {
        const endWin = buildWorkingHourWindow(project.dueDate, 'end', shiftStart, shiftEnd);
        if (endWin) {
            await syncAndNotifyEvent({
                kind: 'project_end',
                action,
                skipEmail,
                recordId: projectId,
                slot: 'end',
                linkUrl: `/projects/${projectId}`,
                statusOverride: isCompleted ? 'completed' : 'scheduled',
                title: `🏁 Project End / Deadline: ${project.name}`,
                description: [
                    `Target delivery date for "${project.name}"`,
                    `Status: ${project.status} · Progress: ${project.progress || 0}%`,
                    clientName ? `Client: ${clientName}` : ''
                ].filter(Boolean).join('\n'),
                startAt: endWin.startAt,
                endAt: endWin.endAt,
                reminderMinutes: 1440,
                ownerId,
                clientId,
                clientName,
                attendeeIds,
                actorUser
            }).catch((err) => console.error('[Project End Sync]', err.message));
        }
    }

    // Milestones with dueDate
    if (Array.isArray(project.milestones)) {
        for (let i = 0; i < project.milestones.length; i++) {
            const m = project.milestones[i];
            if (!m?.dueDate || !m?.name) continue;
            const slotKey = `ms-${m._id ? String(m._id) : i}`;
            const msDone = Boolean(m.completed || m.status === 'completed');
            const msWin = buildWorkingHourWindow(m.dueDate, 'end', shiftStart, shiftEnd);
            if (!msWin) continue;

            await syncAndNotifyEvent({
                kind: 'project_milestone',
                action: msDone ? 'completed' : action,
                skipEmail,
                recordId: `${projectId}:${slotKey}`,
                slot: 'main',
                linkUrl: `/projects/${projectId}`,
                statusOverride: msDone ? 'completed' : 'scheduled',
                title: `🎯 Milestone Due (${project.name}): ${m.name}`,
                description: m.description || `Project milestone "${m.name}" for ${project.name}`,
                startAt: msWin.startAt,
                endAt: msWin.endAt,
                reminderMinutes: 1440,
                ownerId,
                clientId,
                clientName,
                attendeeIds,
                actorUser
            }).catch((err) => console.error('[Project Milestone Sync]', err.message));
        }
    }
}

async function cancelProjectFromGoogle(projectId, actorUser = null) {
    const pid = String(projectId || '');
    if (!pid) return;
    const links = await GoogleCalendarEventLink.find({
        status: { $ne: 'cancelled' },
        $or: [
            { entityId: pid, entityType: { $in: ['project_start', 'project_end'] } },
            { entityType: 'project_milestone', entityId: new RegExp(`^${pid}:`) }
        ]
    }).catch(() => []);

    for (const l of links) {
        await cancelLinkRecord(l, actorUser);
    }
}

// ── 2. PROJECT CHECKPOINTS ────────────────────────────────────────────────────
async function syncCheckpointToGoogle(cp, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!cp || !cp.dueDate) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncTasks === false) return;

    const cpId = String(cp._id || cp.id);
    const project = cp.projectId ? await Project.findById(cp.projectId).lean().catch(() => null) : null;
    const { ownerId: projOwner, attendeeIds } = extractProjectTeam(project);
    const assignedId = cp.assignedTo && /^[a-f0-9]{24}$/i.test(String(cp.assignedTo)) ? String(cp.assignedTo) : '';
    const mergedAttendees = Array.from(new Set([...(attendeeIds || []), ...(assignedId ? [assignedId] : [])]));

    const win = buildWorkingHourWindow(cp.dueDate, 'end', shiftStart, shiftEnd);
    if (!win) return;

    await syncAndNotifyEvent({
        kind: 'project_checkpoint',
        action: cp.status === 'completed' ? 'completed' : action,
        skipEmail,
        recordId: cpId,
        slot: 'main',
        linkUrl: project ? `/projects/${project._id}` : '/projects',
        statusOverride: cp.status === 'completed' ? 'completed' : 'scheduled',
        title: `✅ Checkpoint Due${project ? ` (${project.name})` : ''}: ${cp.title}`,
        description: `Phase: ${cp.phase || 'General'} · Priority: ${cp.priority || 'medium'} · Status: ${cp.status}`,
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 120,
        ownerId: assignedId || projOwner,
        clientId: project?.clientId ? String(project.clientId) : '',
        attendeeIds: mergedAttendees,
        actorUser
    }).catch((err) => console.error('[Checkpoint Sync]', err.message));
}

async function cancelCheckpointFromGoogle(cpId, actorUser = null) {
    const link = await GoogleCalendarEventLink.findOne({
        entityType: 'project_checkpoint',
        entityId: String(cpId),
        status: { $ne: 'cancelled' }
    }).catch(() => null);
    if (link) await cancelLinkRecord(link, actorUser);
}

// ── 3. PROJECT CLIENT FOLLOW-UPS ──────────────────────────────────────────────
async function syncProjectFollowUpToGoogle(followup, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!followup || !followup.followUpDate) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncProjects === false) return;

    const project = followup.projectId ? await Project.findById(followup.projectId).lean().catch(() => null) : null;
    const { ownerId, attendeeIds } = extractProjectTeam(project);
    const win = buildWorkingHourWindow(followup.followUpDate, 'start', shiftStart, shiftEnd);
    if (!win) return;

    await syncAndNotifyEvent({
        kind: 'project_followup',
        action: followup.status === 'completed' ? 'completed' : action,
        skipEmail,
        recordId: String(followup._id || followup.id),
        slot: 'main',
        linkUrl: project ? `/projects/${project._id}` : '/projects',
        statusOverride: followup.status === 'completed' ? 'completed' : 'scheduled',
        title: `📞 Client Follow-up${project ? ` (${project.name})` : ''}`,
        description: followup.summary || 'Scheduled project follow-up',
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 30,
        ownerId,
        clientId: project?.clientId ? String(project.clientId) : '',
        attendeeIds,
        actorUser
    }).catch((err) => console.error('[Project FollowUp Sync]', err.message));
}

// ── 4. TASKS ──────────────────────────────────────────────────────────────────
async function syncTaskToGoogle(task, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!task) return;
    const targetDate = task.dueDate || task.slaDueAt;
    if (!targetDate) return;

    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncTasks === false) return;

    const project = task.projectId ? await Project.findById(task.projectId).lean().catch(() => null) : null;
    const { ownerId: projOwner } = extractProjectTeam(project);
    const attendees = [];
    if (task.assigneeId && /^[a-f0-9]{24}$/i.test(String(task.assigneeId))) attendees.push(String(task.assigneeId));
    if (task.creatorId && /^[a-f0-9]{24}$/i.test(String(task.creatorId))) attendees.push(String(task.creatorId));
    if (projOwner && /^[a-f0-9]{24}$/i.test(String(projOwner))) attendees.push(String(projOwner));

    const win = buildWorkingHourWindow(targetDate, 'end', shiftStart, shiftEnd);
    if (!win) return;

    const isDone = ['done', 'completed'].includes(String(task.status || '').toLowerCase());
    await syncAndNotifyEvent({
        kind: 'task_due',
        action: isDone ? 'completed' : action,
        skipEmail,
        recordId: String(task._id || task.id),
        slot: 'main',
        linkUrl: `/tasks/${task._id || task.id}`,
        statusOverride: isDone ? 'completed' : 'scheduled',
        title: `📌 Task Due${project ? ` (${project.name})` : ''}: ${task.title}`,
        description: [
            task.description || '',
            `Priority: ${task.priority || 'medium'} · Status: ${task.status || 'todo'}`
        ].filter(Boolean).join('\n'),
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 60,
        ownerId: task.assigneeId ? String(task.assigneeId) : String(task.creatorId || ''),
        clientId: project?.clientId ? String(project.clientId) : '',
        attendeeIds: Array.from(new Set(attendees)),
        actorUser
    }).catch((err) => console.error('[Task Sync]', err.message));
}

async function cancelTaskFromGoogle(taskId, actorUser = null) {
    const link = await GoogleCalendarEventLink.findOne({
        entityType: 'task_due',
        entityId: String(taskId),
        status: { $ne: 'cancelled' }
    }).catch(() => null);
    if (link) await cancelLinkRecord(link, actorUser);
}

// ── 5. AMC CONTRACTS ──────────────────────────────────────────────────────────
async function syncAmcToGoogle(amc, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!amc) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncBillingAndAssets === false) return;

    const amcId = String(amc._id || amc.id);
    const clientId = amc.clientId?._id ? String(amc.clientId._id) : String(amc.clientId || '');
    const clientName = amc.clientId?.company || amc.clientId?.name || (await resolveClientName(clientId));
    const creatorId = amc.createdBy ? String(amc.createdBy) : '';
    const isCancelled = amc.status === 'cancelled';

    if (amc.startDate) {
        const startWin = buildWorkingHourWindow(amc.startDate, 'start', shiftStart, shiftEnd);
        if (startWin) {
            await syncAndNotifyEvent({
                kind: 'amc_start',
                action: isCancelled ? 'cancelled' : action,
                skipEmail,
                recordId: amcId,
                slot: 'start',
                linkUrl: '/amc',
                statusOverride: isCancelled ? 'cancelled' : 'scheduled',
                title: `🛡️ AMC Start: ${amc.name}`,
                description: `AMC Contract "${amc.name}" (${amc.frequency || 'annually'}) · Amount: ${amc.amount}`,
                startAt: startWin.startAt,
                endAt: startWin.endAt,
                reminderMinutes: 60,
                ownerId: creatorId,
                clientId,
                clientName,
                actorUser
            }).catch((err) => console.error('[AMC Start Sync]', err.message));
        }
    }

    if (amc.endDate) {
        const endWin = buildWorkingHourWindow(amc.endDate, 'end', shiftStart, shiftEnd);
        if (endWin) {
            await syncAndNotifyEvent({
                kind: 'amc_end',
                action: isCancelled ? 'cancelled' : action,
                skipEmail,
                recordId: amcId,
                slot: 'end',
                linkUrl: '/amc',
                statusOverride: isCancelled ? 'cancelled' : 'scheduled',
                title: `⚠️ AMC Expiry / Renewal: ${amc.name}`,
                description: `AMC Contract "${amc.name}" expires on ${new Date(amc.endDate).toLocaleDateString()} · Amount: ${amc.amount}`,
                startAt: endWin.startAt,
                endAt: endWin.endAt,
                reminderMinutes: 1440,
                ownerId: creatorId,
                clientId,
                clientName,
                actorUser
            }).catch((err) => console.error('[AMC End Sync]', err.message));
        }
    }
}

async function cancelAmcFromGoogle(amcId, actorUser = null) {
    const links = await GoogleCalendarEventLink.find({
        entityType: { $in: ['amc_start', 'amc_end'] },
        entityId: String(amcId),
        status: { $ne: 'cancelled' }
    }).catch(() => []);
    for (const l of links) await cancelLinkRecord(l, actorUser);
}

// ── 6. DOMAINS ────────────────────────────────────────────────────────────────
async function syncDomainToGoogle(domain, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!domain || !domain.expiryDate) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncBillingAndAssets === false) return;

    const clientId = domain.clientId?._id ? String(domain.clientId._id) : String(domain.clientId || '');
    const clientName = domain.clientId?.company || domain.clientId?.name || (await resolveClientName(clientId));
    const win = buildWorkingHourWindow(domain.expiryDate, 'end', shiftStart, shiftEnd);
    if (!win) return;

    await syncAndNotifyEvent({
        kind: 'domain_expiry',
        action: domain.status === 'cancelled' ? 'cancelled' : action,
        skipEmail,
        recordId: String(domain._id || domain.id),
        slot: 'main',
        linkUrl: '/domains',
        title: `🌐 Domain Expiry: ${domain.domainName}`,
        description: `Provider: ${domain.provider} · Renewal Amount: ${domain.amount}`,
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 1440,
        ownerId: domain.createdBy ? String(domain.createdBy) : '',
        clientId,
        clientName,
        actorUser
    }).catch((err) => console.error('[Domain Sync]', err.message));
}

async function cancelDomainFromGoogle(domainId, actorUser = null) {
    const link = await GoogleCalendarEventLink.findOne({
        entityType: 'domain_expiry',
        entityId: String(domainId),
        status: { $ne: 'cancelled' }
    }).catch(() => null);
    if (link) await cancelLinkRecord(link, actorUser);
}

// ── 7. HOSTING ────────────────────────────────────────────────────────────────
async function syncHostingToGoogle(hosting, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!hosting || !hosting.renewalDate) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncBillingAndAssets === false) return;

    const clientId = hosting.clientId?._id ? String(hosting.clientId._id) : String(hosting.clientId || '');
    const clientName = hosting.clientId?.company || hosting.clientId?.name || (await resolveClientName(clientId));
    const win = buildWorkingHourWindow(hosting.renewalDate, 'end', shiftStart, shiftEnd);
    if (!win) return;

    const isTerminated = hosting.status === 'terminated';
    await syncAndNotifyEvent({
        kind: 'hosting_expiry',
        action: isTerminated ? 'cancelled' : action,
        skipEmail,
        recordId: String(hosting._id || hosting.id),
        slot: 'main',
        linkUrl: '/hosting',
        title: `🖥️ Hosting Renewal: ${hosting.name}`,
        description: `Provider: ${hosting.provider} · Plan: ${hosting.plan || '-'} · Cost: ${hosting.cost}`,
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 1440,
        ownerId: hosting.createdBy ? String(hosting.createdBy) : '',
        clientId,
        clientName,
        actorUser
    }).catch((err) => console.error('[Hosting Sync]', err.message));
}

async function cancelHostingFromGoogle(hostingId, actorUser = null) {
    const link = await GoogleCalendarEventLink.findOne({
        entityType: 'hosting_expiry',
        entityId: String(hostingId),
        status: { $ne: 'cancelled' }
    }).catch(() => null);
    if (link) await cancelLinkRecord(link, actorUser);
}

// ── 8. INVOICES ───────────────────────────────────────────────────────────────
async function syncInvoiceToGoogle(invoice, actorUser = null, action = 'created', { skipEmail = false } = {}) {
    if (!invoice || !invoice.dueDate) return;
    const { gc, shiftStart, shiftEnd } = await getConfigSettings();
    if (gc.syncBillingAndAssets === false) return;

    const isPaidOrCancelled = invoice.status === 'paid' || invoice.status === 'cancelled';
    const win = buildWorkingHourWindow(invoice.dueDate, 'end', shiftStart, shiftEnd);
    if (!win) return;

    const clientName = await resolveClientName(invoice.clientId);
    await syncAndNotifyEvent({
        kind: 'invoice_due',
        action: invoice.status === 'cancelled' ? 'cancelled' : invoice.status === 'paid' ? 'completed' : action,
        skipEmail,
        recordId: String(invoice._id || invoice.id),
        slot: 'main',
        linkUrl: `/invoices/${invoice._id || invoice.id}`,
        statusOverride: isPaidOrCancelled ? 'completed' : 'scheduled',
        title: `💳 Invoice Due #${invoice.invoiceNumber}${clientName ? ` (${clientName})` : ''}`,
        description: `Amount: ${invoice.total} ${invoice.currency || 'INR'} · Status: ${invoice.status}`,
        startAt: win.startAt,
        endAt: win.endAt,
        reminderMinutes: 1440,
        ownerId: invoice.createdBy ? String(invoice.createdBy) : '',
        clientId: invoice.clientId ? String(invoice.clientId) : '',
        clientName,
        actorUser
    }).catch((err) => console.error('[Invoice Sync]', err.message));
}

async function cancelInvoiceFromGoogle(invoiceId, actorUser = null) {
    const link = await GoogleCalendarEventLink.findOne({
        entityType: 'invoice_due',
        entityId: String(invoiceId),
        status: { $ne: 'cancelled' }
    }).catch(() => null);
    if (link) await cancelLinkRecord(link, actorUser);
}

// ── 9. BACKFILL ALL UPCOMING CRM ITEMS ────────────────────────────────────────
async function syncAllUpcomingCrmToGoogle(actorUser = null) {
    const now = new Date();
    const pastGrace = new Date(now.getTime() - 24 * 60 * 60000);

    const [events, meetings, leads, projects, checkpoints, followups, tasks, amcs, domains, hostings, invoices] =
        await Promise.all([
            CalendarEvent.find({ status: 'scheduled', startAt: { $gte: pastGrace } }).limit(50),
            SalesMeeting.find({ status: 'scheduled', scheduledAt: { $gte: pastGrace } }).limit(50),
            Lead.find({ 'reminder.date': { $gte: pastGrace }, 'reminder.completed': { $ne: true } }).limit(50),
            Project.find({ status: { $ne: 'completed' }, dueDate: { $gte: pastGrace } }).limit(50),
            ProjectCheckpoint.find({ status: { $ne: 'completed' }, dueDate: { $gte: pastGrace } }).limit(50),
            ProjectFollowUp.find({ status: { $ne: 'completed' }, followUpDate: { $gte: pastGrace } }).limit(50),
            Task.find({ status: { $nin: ['done', 'completed'] }, dueDate: { $gte: pastGrace } }).limit(50),
            Amc.find({ status: { $ne: 'cancelled' }, endDate: { $gte: pastGrace } }).limit(50),
            Domain.find({ status: { $ne: 'cancelled' }, expiryDate: { $gte: pastGrace } }).limit(50),
            Hosting.find({ status: { $ne: 'terminated' }, renewalDate: { $gte: pastGrace } }).limit(50),
            Invoice.find({ status: { $in: ['pending', 'partially-paid', 'overdue'] }, dueDate: { $gte: pastGrace } }).limit(50)
        ]);

    let attempted = 0;
    let googleSyncedCount = 0;
    let firstError = '';

    for (const ev of events) {
        attempted += 1;
        const res = await syncAndNotifyEvent({
            kind: 'calendar_event',
            action: 'updated',
            skipEmail: true,
            recordId: ev._id.toString(),
            title: ev.title,
            description: ev.description || ev.notes || '',
            startAt: ev.startAt,
            endAt: ev.endAt,
            allDay: Boolean(ev.allDay),
            location: ev.location || '',
            meetingLink: ev.meetingLink || '',
            reminderMinutes: ev.reminderMinutes || 15,
            ownerId: ev.ownerId,
            ownerName: ev.ownerName,
            clientId: ev.clientId,
            clientName: ev.clientName,
            leadId: ev.leadId,
            attendeeIds: ev.attendeeIds || [],
            externalEmails: ev.externalEmails || [],
            existingGoogleEventId: ev.googleEventId || '',
            existingGoogleWorkspaceEventId: ev.googleWorkspaceEventId || '',
            actorUser
        });
        if (res.googleSynced) googleSyncedCount += 1;
        else if (!firstError && res.googleSyncError) firstError = res.googleSyncError;
    }

    for (const sm of meetings) {
        attempted += 1;
        const res = await syncAndNotifyEvent({
            kind: 'sales_meeting',
            action: 'updated',
            skipEmail: true,
            recordId: sm._id.toString(),
            title: sm.title,
            description: sm.notes || '',
            startAt: sm.scheduledAt,
            endAt: sm.endedAt || new Date(new Date(sm.scheduledAt).getTime() + (sm.durationMinutes || 30) * 60000),
            meetingLink: sm.meetingLink || '',
            ownerId: sm.ownerId ? sm.ownerId.toString() : '',
            ownerName: sm.ownerName,
            clientName: sm.company || sm.leadName || '',
            leadId: sm.leadId ? sm.leadId.toString() : '',
            externalEmails: normalizeEmails(sm.guestEmails || []),
            existingGoogleEventId: sm.googleEventId || '',
            existingGoogleWorkspaceEventId: sm.googleWorkspaceEventId || '',
            actorUser
        });
        if (res.googleSynced) googleSyncedCount += 1;
        else if (!firstError && res.googleSyncError) firstError = res.googleSyncError;
    }

    for (const lead of leads) {
        attempted += 1;
        const res = await syncAndNotifyEvent({
            kind: 'lead_followup',
            action: 'updated',
            skipEmail: true,
            recordId: lead._id.toString(),
            title: `Follow-up: ${lead.company || lead.name}`,
            description: lead.lastNote || `Scheduled follow-up for lead ${lead.name}`,
            startAt: lead.reminder.date,
            endAt: new Date(new Date(lead.reminder.date).getTime() + 30 * 60000),
            reminderMinutes: lead.reminder.reminderMinutes || 15,
            ownerId: lead.assignedTo || (lead.createdBy ? lead.createdBy.toString() : ''),
            ownerName: lead.assignedToName || lead.createdByName || '',
            clientName: lead.company || lead.name,
            leadId: lead._id.toString(),
            existingGoogleEventId: lead.reminder.googleReminderEventId || '',
            existingGoogleWorkspaceEventId: lead.reminder.googleWorkspaceEventId || '',
            actorUser
        });
        if (res.googleSynced) googleSyncedCount += 1;
        else if (!firstError && res.googleSyncError) firstError = res.googleSyncError;
    }

    for (const p of projects) { attempted += 1; await syncProjectToGoogle(p, actorUser, 'updated', { skipEmail: true }); }
    for (const cp of checkpoints) { attempted += 1; await syncCheckpointToGoogle(cp, actorUser, 'updated', { skipEmail: true }); }
    for (const fu of followups) { attempted += 1; await syncProjectFollowUpToGoogle(fu, actorUser, 'updated', { skipEmail: true }); }
    for (const t of tasks) { attempted += 1; await syncTaskToGoogle(t, actorUser, 'updated', { skipEmail: true }); }
    for (const a of amcs) { attempted += 1; await syncAmcToGoogle(a, actorUser, 'updated', { skipEmail: true }); }
    for (const d of domains) { attempted += 1; await syncDomainToGoogle(d, actorUser, 'updated', { skipEmail: true }); }
    for (const h of hostings) { attempted += 1; await syncHostingToGoogle(h, actorUser, 'updated', { skipEmail: true }); }
    for (const inv of invoices) { attempted += 1; await syncInvoiceToGoogle(inv, actorUser, 'updated', { skipEmail: true }); }

    const latestLinks = await GoogleCalendarEventLink.find({ status: 'scheduled' })
        .sort({ updatedAt: -1 })
        .limit(100)
        .select('googleWorkspaceEventId googlePersonalEvents lastError')
        .lean()
        .catch(() => []);

    const totalLinksSynced = latestLinks.filter(
        (l) => Boolean(l.googleWorkspaceEventId) || (l.googlePersonalEvents || []).length > 0
    ).length;
    const latestErrLink = latestLinks.find((l) => Boolean(l.lastError));

    return {
        attempted,
        syncedCount: Math.max(googleSyncedCount, totalLinksSynced),
        failedCount: latestLinks.filter((l) => Boolean(l.lastError)).length,
        lastError: firstError || latestErrLink?.lastError || ''
    };
}

module.exports = {
    buildWorkingHourWindow,
    syncProjectToGoogle,
    cancelProjectFromGoogle,
    syncCheckpointToGoogle,
    cancelCheckpointFromGoogle,
    syncProjectFollowUpToGoogle,
    syncTaskToGoogle,
    cancelTaskFromGoogle,
    syncAmcToGoogle,
    cancelAmcFromGoogle,
    syncDomainToGoogle,
    cancelDomainFromGoogle,
    syncHostingToGoogle,
    cancelHostingFromGoogle,
    syncInvoiceToGoogle,
    cancelInvoiceFromGoogle,
    syncAllUpcomingCrmToGoogle
};

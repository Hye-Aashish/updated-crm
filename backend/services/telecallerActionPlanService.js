const Quotation = require('../models/Quotation');
const {
    buildLeadCallTrackingReport,
    getIstDayBounds,
    formatElapsedShort
} = require('./salesAnalyticsService');

const IST_OFFSET_MS = 330 * 60000;
const HOT_SIGNAL_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const SLA_MINUTES = 15;

const SLOT_META = {
    morning: { id: 'morning', label: 'Morning (9 AM – 12 PM)', shortLabel: 'Morning' },
    afternoon: { id: 'afternoon', label: 'Afternoon (12 PM – 4 PM)', shortLabel: 'Afternoon' },
    evening: { id: 'evening', label: 'Evening (4 PM – 8 PM)', shortLabel: 'Evening' }
};

function getIstHour(date) {
    const d = new Date(new Date(date).getTime() + IST_OFFSET_MS);
    return d.getUTCHours();
}

function slotFromIstHour(hour) {
    if (hour < 12) return 'morning';
    if (hour < 16) return 'afternoon';
    return 'evening';
}

function formatIstTime(date) {
    return new Date(date).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
}

function normPhoneTail(ph) {
    const digits = String(ph || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * Recommends an alternate calling time-slot for leads that haven't picked up
 * based on which IST slots already had unanswered attempts.
 */
function computeSmartRetryRecommendation(history = [], now = new Date()) {
    const currentSlot = slotFromIstHour(getIstHour(now));
    const slotCounts = { morning: 0, afternoon: 0, evening: 0 };
    const callAttempts = (history || [])
        .filter((h) => h && h.kind === 'call' && !h.connected && h.timestamp)
        .slice(0, 6);

    callAttempts.forEach((c) => {
        const s = slotFromIstHour(getIstHour(c.timestamp));
        slotCounts[s] += 1;
    });

    const lastAttemptSlot = callAttempts[0]
        ? slotFromIstHour(getIstHour(callAttempts[0].timestamp))
        : null;

    // Prefer an alternate slot different from lastAttemptSlot with fewest missed calls
    const candidateSlots = ['morning', 'afternoon', 'evening'].sort((a, b) => {
        if (a === lastAttemptSlot && b !== lastAttemptSlot) return 1;
        if (b === lastAttemptSlot && a !== lastAttemptSlot) return -1;
        return slotCounts[a] - slotCounts[b];
    });

    const recommendedSlot = candidateSlots[0] || 'afternoon';
    const bestSlotNow = recommendedSlot === currentSlot;
    const triedSlotLabel = lastAttemptSlot ? SLOT_META[lastAttemptSlot].shortLabel : 'Earlier';
    const triedCount = lastAttemptSlot ? slotCounts[lastAttemptSlot] : callAttempts.length;
    const recMeta = SLOT_META[recommendedSlot];

    return {
        currentSlot,
        lastAttemptSlot: lastAttemptSlot || '',
        recommendedSlot,
        recommendedSlotLabel: recMeta.label,
        recommendedSlotShort: recMeta.shortLabel,
        bestSlotNow,
        slotCounts,
        retryReason: bestSlotNow
            ? `${triedSlotLabel} ${Math.max(1, triedCount)}x no answer · Best slot now (${recMeta.shortLabel})`
            : `${triedSlotLabel} ${Math.max(1, triedCount)}x no answer · Try ${recMeta.label}`
    };
}

/**
 * Pure classifier sorting active leads into 5 mutually exclusive Daily Workspace queues.
 */
function classifyActionPlanLeads({
    leadRows = [],
    recentQuotations = [],
    now = new Date(),
    dayStart,
    dayEnd
}) {
    const nowMs = now.getTime();
    const dayStartMs = new Date(dayStart).getTime();
    const dayEndMs = new Date(dayEnd).getTime();
    const currentSlot = slotFromIstHour(getIstHour(now));

    // Index recent quotation views by leadId, phone tail, and email
    const quoteByLeadId = new Map();
    const quoteByPhone = new Map();
    const quoteByEmail = new Map();

    const recordQuote = (map, key, q) => {
        if (!key) return;
        const prev = map.get(key);
        if (!prev || new Date(q.lastViewedAt) > new Date(prev.lastViewedAt)) {
            map.set(key, q);
        }
    };

    recentQuotations.forEach((q) => {
        if (!q || !q.lastViewedAt) return;
        const viewedMs = new Date(q.lastViewedAt).getTime();
        if (nowMs - viewedMs > HOT_SIGNAL_WINDOW_MS) return;
        if (q.leadId) recordQuote(quoteByLeadId, String(q.leadId), q);
        const tail = normPhoneTail(q.clientPhone);
        if (tail) recordQuote(quoteByPhone, tail, q);
        const email = String(q.clientEmail || '').trim().toLowerCase();
        if (email) recordQuote(quoteByEmail, email, q);
    });

    const p1HotSignals = [];
    const p2NewLeadsSla = [];
    const p3TodayFollowups = [];
    const p4OverdueFollowups = [];
    const p5SmartRetry = [];
    let unscheduledOtherActive = 0;

    leadRows.forEach((lead) => {
        if (!lead || lead.isClosed) return;

        const baseItem = {
            id: lead.id,
            name: lead.name,
            company: lead.company || '',
            phone: lead.phone || '',
            email: lead.email || '',
            stage: lead.stage || 'new',
            value: Number(lead.value) || 0,
            source: lead.source || 'Direct',
            project: lead.project || '',
            assignedTo: lead.assignedTo || '',
            assignedToName: lead.assignedToName || 'Unassigned',
            totalCalls: lead.totalCalls || 0,
            connectedCalls: lead.connectedCalls || 0,
            callsOnDay: lead.callsOnDay || 0,
            lastOutcome: lead.lastOutcome || '',
            lastNote: lead.lastNote || '',
            lastCallAt: lead.lastCallAt || null,
            reminderDate: lead.reminderDate || null,
            idleLabel: lead.idleLabel || '',
            recordingsCount: lead.recordingsCount || 0,
            latestRecordingUrl: lead.latestRecordingUrl || ''
        };

        // 1. Priority 1 — Hot Signals (Quotation opened within last 60 minutes)
        const tail = normPhoneTail(lead.phone);
        const emailLower = String(lead.email || '').trim().toLowerCase();
        const matchedQuote =
            quoteByLeadId.get(String(lead.id)) ||
            (tail ? quoteByPhone.get(tail) : null) ||
            (emailLower ? quoteByEmail.get(emailLower) : null);

        if (matchedQuote) {
            const viewedAt = new Date(matchedQuote.lastViewedAt);
            const minsAgo = Math.max(1, Math.floor((nowMs - viewedAt.getTime()) / 60000));
            const qtLabel = matchedQuote.quotationNumber ? `#${matchedQuote.quotationNumber}` : 'Quotation';
            p1HotSignals.push({
                ...baseItem,
                priorityLevel: 1,
                priorityKey: 'hot_signals',
                priorityLabel: 'Priority 1 · Hot Signal',
                badgeText: `Quote Opened ${minsAgo}m ago`,
                actionReason: `${qtLabel} opened ${minsAgo} min ago (${matchedQuote.viewCount || 1} view${(matchedQuote.viewCount || 1) > 1 ? 's' : ''}) — call now!`,
                hotQuotation: {
                    id: String(matchedQuote._id || ''),
                    quotationNumber: matchedQuote.quotationNumber || '',
                    grandTotal: Number(matchedQuote.grandTotal) || 0,
                    viewCount: Number(matchedQuote.viewCount) || 1,
                    lastViewedAt: viewedAt,
                    minsAgo
                }
            });
            return;
        }

        // 2. Priority 2 — New Leads (15-min SLA: 0 calls & 0 manual follow-ups done)
        if ((lead.totalCalls || 0) === 0 && (lead.followupsDoneCount || 0) === 0) {
            const refDate = new Date(lead.assignedAt || lead.createdAt || now);
            const waitMs = Math.max(0, nowMs - refDate.getTime());
            const waitMinutes = Math.floor(waitMs / 60000);
            const slaBreached = waitMinutes > SLA_MINUTES;
            const slaRemainingMinutes = Math.max(0, SLA_MINUTES - waitMinutes);

            p2NewLeadsSla.push({
                ...baseItem,
                priorityLevel: 2,
                priorityKey: 'new_leads_sla',
                priorityLabel: 'Priority 2 · New Lead (15m SLA)',
                badgeText: slaBreached
                    ? `SLA Breached · ${formatElapsedShort(waitMs)}`
                    : `${slaRemainingMinutes}m left in 15m SLA`,
                actionReason: slaBreached
                    ? `New lead waiting for ${formatElapsedShort(waitMs)} — place first call immediately.`
                    : `Fresh lead (${waitMinutes}m ago) — complete 1st call within ${slaRemainingMinutes} min.`,
                slaBreached,
                waitMinutes,
                slaRemainingMinutes,
                assignedAt: refDate
            });
            return;
        }

        // 3. Priority 3 — Today's Scheduled Follow-ups (Time-slot order)
        const remTime = lead.reminderDate && !lead.reminderCompleted
            ? new Date(lead.reminderDate).getTime()
            : null;

        if (remTime !== null && remTime >= dayStartMs && remTime <= dayEndMs) {
            const slotStr = formatIstTime(remTime);
            const isEarlierToday = remTime < nowMs;
            p3TodayFollowups.push({
                ...baseItem,
                priorityLevel: 3,
                priorityKey: 'today_followups',
                priorityLabel: 'Priority 3 · Today Follow-up',
                badgeText: isEarlierToday ? `Due Earlier · ${slotStr}` : slotStr,
                actionReason: isEarlierToday
                    ? `Scheduled earlier today at ${slotStr}${lead.lastNote ? ` · "${lead.lastNote.slice(0, 70)}"` : ''}`
                    : `Scheduled today at ${slotStr}${lead.lastNote ? ` · "${lead.lastNote.slice(0, 70)}"` : ''}`,
                scheduledTimeMs: remTime,
                scheduledTimeLabel: slotStr,
                isEarlierToday
            });
            return;
        }

        // 4. Priority 4 — Overdue Follow-ups (Missed yesterday or earlier)
        if (remTime !== null && remTime < dayStartMs) {
            const overdueMs = Math.max(0, nowMs - remTime);
            const overdueShort = formatElapsedShort(overdueMs);
            p4OverdueFollowups.push({
                ...baseItem,
                priorityLevel: 4,
                priorityKey: 'overdue_followups',
                priorityLabel: 'Priority 4 · Overdue Alert',
                badgeText: `Missed · ${overdueShort} ago`,
                actionReason: `Follow-up missed ${overdueShort} ago${lead.lastNote ? ` · "${lead.lastNote.slice(0, 70)}"` : ''}`,
                overdueMs,
                overdueLabel: overdueShort,
                scheduledTimeMs: remTime
            });
            return;
        }

        // 5. Priority 5 — Smart Retry Pool (Not picking up -> alternate time-slot)
        if (lead.isNotPickingUp) {
            const retryInfo = computeSmartRetryRecommendation(lead.history, now);
            const throttledToday = (lead.callsOnDay || 0) >= 3;
            p5SmartRetry.push({
                ...baseItem,
                priorityLevel: 5,
                priorityKey: 'smart_retry',
                priorityLabel: 'Priority 5 · Smart Retry',
                badgeText: throttledToday
                    ? `${lead.callsOnDay}x dialed today`
                    : retryInfo.bestSlotNow
                    ? `Best Slot Now · ${retryInfo.recommendedSlotShort}`
                    : `Try ${retryInfo.recommendedSlotShort}`,
                actionReason: throttledToday
                    ? `Dialed ${lead.callsOnDay}x today — retry in next slot (${retryInfo.recommendedSlotLabel}).`
                    : retryInfo.retryReason,
                throttledToday,
                ...retryInfo
            });
            return;
        }

        unscheduledOtherActive += 1;
    });

    // Deterministic priority sorting within each tier
    p1HotSignals.sort((a, b) => new Date(b.hotQuotation.lastViewedAt) - new Date(a.hotQuotation.lastViewedAt));
    p2NewLeadsSla.sort((a, b) => {
        // Active <=15m SLA first (closest to deadline first), then recent SLA breaches
        if (!a.slaBreached && b.slaBreached) return -1;
        if (a.slaBreached && !b.slaBreached) return 1;
        if (!a.slaBreached && !b.slaBreached) return b.waitMinutes - a.waitMinutes;
        return a.waitMinutes - b.waitMinutes;
    });
    p3TodayFollowups.sort((a, b) => a.scheduledTimeMs - b.scheduledTimeMs);
    p4OverdueFollowups.sort((a, b) => b.scheduledTimeMs - a.scheduledTimeMs);
    p5SmartRetry.sort((a, b) => {
        if (a.throttledToday !== b.throttledToday) return a.throttledToday ? 1 : -1;
        if (a.bestSlotNow !== b.bestSlotNow) return a.bestSlotNow ? -1 : 1;
        return (a.callsOnDay - b.callsOnDay) || (b.totalCalls - a.totalCalls);
    });

    const queue = [
        ...p1HotSignals,
        ...p2NewLeadsSla,
        ...p3TodayFollowups,
        ...p4OverdueFollowups,
        ...p5SmartRetry
    ];

    return {
        currentSlot,
        currentSlotLabel: SLOT_META[currentSlot]?.label || 'Working Hours',
        counts: {
            totalInQueue: queue.length,
            hotSignals: p1HotSignals.length,
            newLeadsSla: p2NewLeadsSla.length,
            slaActiveWithin15m: p2NewLeadsSla.filter((x) => !x.slaBreached).length,
            slaBreachedCount: p2NewLeadsSla.filter((x) => x.slaBreached).length,
            todayFollowups: p3TodayFollowups.length,
            overdueFollowups: p4OverdueFollowups.length,
            smartRetry: p5SmartRetry.length,
            smartRetryBestNow: p5SmartRetry.filter((x) => x.bestSlotNow && !x.throttledToday).length,
            unscheduledOtherActive
        },
        buckets: {
            hot_signals: p1HotSignals,
            new_leads_sla: p2NewLeadsSla,
            today_followups: p3TodayFollowups,
            overdue_followups: p4OverdueFollowups,
            smart_retry: p5SmartRetry
        },
        queue
    };
}

/**
 * Fetches authorized leads, CallMetrics logs, and recent quotation views
 * to construct the Telecaller's Daily Workspace ("Today's Action Plan").
 */
async function buildTelecallerActionPlan({ agentIds, agentNames }) {
    const now = new Date();
    const { dateYmd, dayStart, dayEnd } = getIstDayBounds();
    const oneHourAgo = new Date(now.getTime() - HOT_SIGNAL_WINDOW_MS);

    const [trackingReport, recentQuotations] = await Promise.all([
        buildLeadCallTrackingReport({
            date: dateYmd,
            agentIds,
            agentNames
        }),
        Quotation.find({
            lastViewedAt: { $gte: oneHourAgo },
            status: { $nin: ['rejected', 'expired'] }
        })
            .select('quotationNumber leadId clientName clientPhone clientEmail grandTotal viewCount lastViewedAt')
            .sort({ lastViewedAt: -1 })
            .lean()
    ]);

    const classified = classifyActionPlanLeads({
        leadRows: trackingReport.leads || [],
        recentQuotations: recentQuotations || [],
        now,
        dayStart,
        dayEnd
    });

    return {
        date: dateYmd,
        generatedAt: now.toISOString(),
        ...classified
    };
}

module.exports = {
    buildTelecallerActionPlan,
    classifyActionPlanLeads,
    computeSmartRetryRecommendation,
    getIstHour,
    slotFromIstHour
};

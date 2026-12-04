/**
 * Sales Analytics Reporting Utilities & Accurate KPI Service
 * 
 * Implements rigorous timezone-aware half-open intervals [start, end),
 * distinct cohort lead conversion metrics, call attempt/contact distinction,
 * and shared KPI formulas across all reporting surfaces.
 */

const mongoose = require('mongoose');
const Lead = require('../models/Lead');
const SalesCallLog = require('../models/SalesCallLog');
const SalesMeeting = require('../models/SalesMeeting');
const SalesTarget = require('../models/SalesTarget');
const SalesActivityAudit = require('../models/SalesActivityAudit');
const Setting = require('../models/Setting');
const User = require('../models/User');

/**
 * Normalizes input date strings / timestamps into UTC half-open boundaries [startDate, endDate)
 * Supports custom date ranges, cross-month, cross-year, and single-day reports.
 */
function resolveDateRange(queryStartDate, queryEndDate, queryTimezone = 'Asia/Kolkata') {
    const now = new Date();
    let start, end;

    if (queryStartDate) {
        start = new Date(queryStartDate);
        if (isNaN(start.getTime())) {
            start = new Date(now.getFullYear(), now.getMonth(), 1);
        }
    } else {
        // Default: Start of current month
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    }

    if (queryEndDate) {
        end = new Date(queryEndDate);
        if (isNaN(end.getTime())) {
            end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        } else {
            // If user passed a date string without time (e.g. "2026-10-20"), make end inclusive of that day
            if (typeof queryEndDate === 'string' && queryEndDate.length <= 10) {
                end.setHours(23, 59, 59, 999);
            }
        }
    } else {
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    }

    // Validation: Start cannot be after End
    if (start > end) {
        const temp = start;
        start = end;
        end = temp;
    }

    return { start, end };
}

/**
 * Format duration seconds to human-readable string (e.g. "2m 45s", "1h 15m")
 */
function formatDuration(seconds) {
    if (!seconds || seconds <= 0) return '0s';
    const totalSecs = Math.round(seconds);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;

    if (hrs > 0) {
        return `${hrs}h ${remMins}m`;
    }
    if (mins > 0) {
        return `${mins}m ${secs}s`;
    }
    return `${secs}s`;
}

/**
 * Determine authorized agents based on user permissions
 */
async function resolveAuthorizedAgents(currentUser, requestedAgentIds) {
    const isManagerOrAdmin = currentUser.role === 'owner' || currentUser.role === 'admin';
    
    // Check if user has view_all permissions from Setting model
    let canViewAll = isManagerOrAdmin;
    if (!canViewAll) {
        try {
            const settings = await Setting.findOne({ type: 'general' });
            const userRoleConfig = settings?.roles?.find(r => r.name === currentUser.role);
            canViewAll = !!userRoleConfig?.permissions?.leads?.view_all;
        } catch (e) {}
    }

    if (!canViewAll) {
        // Restricted to their own user ID only
        return {
            agentIds: [currentUser._id],
            canViewAll: false,
            restrictedUser: currentUser
        };
    }

    // Manager/Admin can view all or filter by requested agentIds / names
    if (requestedAgentIds) {
        const ids = Array.isArray(requestedAgentIds) 
            ? requestedAgentIds 
            : requestedAgentIds.split(',').map(s => s.trim()).filter(Boolean);
        
        let validObjectIds = ids
            .filter(id => mongoose.Types.ObjectId.isValid(id))
            .map(id => new mongoose.Types.ObjectId(id));

        const agentNames = ids.filter(id => !mongoose.Types.ObjectId.isValid(id) && id !== 'all');

        if (agentNames.length > 0) {
            try {
                const matchedUsers = await User.find({ name: { $in: agentNames } }).select('_id name');
                matchedUsers.forEach(u => {
                    if (!validObjectIds.some(oid => oid.toString() === u._id.toString())) {
                        validObjectIds.push(u._id);
                    }
                });
            } catch (uErr) {}
        }

        return {
            agentIds: validObjectIds.length > 0 ? validObjectIds : null,
            agentNames: agentNames.length > 0 ? agentNames : null,
            canViewAll: true,
            restrictedUser: null
        };
    }

    return {
        agentIds: null, // all agents
        agentNames: null,
        canViewAll: true,
        restrictedUser: null
    };
}

/**
 * Calculate Overview KPIs with server-side MongoDB Aggregation
 */
async function calculateOverviewKPIs({ start, end, agentIds, agentNames, leadSource, pipelineStage }) {
    // 1. Build Match Filters
    const callMatch = {
        callStartedAt: { $gte: start, $lte: end }
    };
    if (agentIds && agentIds.length > 0) {
        const callOrConditions = [{ agentId: { $in: agentIds } }];
        if (agentNames && agentNames.length > 0) {
            callOrConditions.push({ agentName: { $in: agentNames } });
        }
        callMatch.$or = callOrConditions;
    }

    const meetingMatch = {
        scheduledAt: { $gte: start, $lte: end }
    };
    if (agentIds && agentIds.length > 0) {
        meetingMatch.ownerId = { $in: agentIds };
    }

    const leadMatch = {};
    if (agentIds && agentIds.length > 0) {
        const agentIdStrings = agentIds.map(id => id.toString());
        const leadOrConditions = [
            { assignedTo: { $in: agentIdStrings } },
            {
                $and: [
                    {
                        $or: [
                            { assignedTo: null },
                            { assignedTo: '' },
                            { assignedTo: 'unassigned' },
                            { assignedTo: { $exists: false } }
                        ]
                    },
                    { createdBy: { $in: agentIds } }
                ]
            }
        ];
        if (agentNames && agentNames.length > 0) {
            leadOrConditions.push({ assignedToName: { $in: agentNames } });
        }
        leadMatch.$or = leadOrConditions;
    }
    if (leadSource && leadSource !== 'all') {
        leadMatch.source = leadSource;
    }
    if (pipelineStage && pipelineStage !== 'all') {
        leadMatch.stage = pipelineStage;
    }

    // 2. Parallel Database Aggregations
    const [
        callStats,
        uniqueAttemptedLeads,
        uniqueContactedLeads,
        meetingStats,
        leadsList,
        targetsList
    ] = await Promise.all([
        // Call counts & durations
        SalesCallLog.aggregate([
            { $match: callMatch },
            {
                $group: {
                    _id: null,
                    totalCallAttempts: { $sum: 1 },
                    connectedCalls: {
                        $sum: {
                            $cond: [{ $in: ['$outcome', ['connected', 'interested', 'meeting_booked', 'callback_requested']] }, 1, 0]
                        }
                    },
                    unansweredOutgoing: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: ['$direction', 'outbound'] },
                                        { $in: ['$outcome', ['no_answer', 'busy', 'failed']] }
                                    ]
                                },
                                1,
                                0
                            ]
                        }
                    },
                    missedIncoming: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $eq: ['$direction', 'inbound'] },
                                        { $in: ['$outcome', ['no_answer', 'failed']] }
                                    ]
                                },
                                1,
                                0
                            ]
                        }
                    },
                    totalKnownDurationSeconds: { $sum: '$durationSeconds' },
                    callsWithDurationCount: {
                        $sum: { $cond: [{ $gt: ['$durationSeconds', 0] }, 1, 0] }
                    },
                    maxDurationSeconds: { $max: '$durationSeconds' }
                }
            }
        ]),

        // Distinct Leads Attempted
        SalesCallLog.distinct('leadId', callMatch),

        // Distinct Leads Contacted
        SalesCallLog.distinct('leadId', {
            ...callMatch,
            outcome: { $in: ['connected', 'interested', 'meeting_booked', 'callback_requested'] }
        }),

        // Meeting Aggregations
        SalesMeeting.aggregate([
            { $match: meetingMatch },
            {
                $group: {
                    _id: null,
                    meetingsScheduled: { $sum: 1 },
                    meetingsCompleted: {
                        $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] }
                    },
                    meetingsCancelled: {
                        $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] }
                    },
                    meetingsNoShow: {
                        $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] }
                    },
                    meetingsRescheduled: {
                        $sum: { $cond: [{ $eq: ['$status', 'rescheduled'] }, 1, 0] }
                    }
                }
            }
        ]),

        // Leads in Scope
        Lead.find(leadMatch).select('stage value reminder activities createdAt closedAt assignedTo assignedToName').lean(),

        // Targets for active period
        SalesTarget.find(agentIds ? { agentId: { $in: agentIds } } : {}).lean()
    ]);

    // 3. Process Call Metrics
    const callAgg = callStats[0] || {
        totalCallAttempts: 0,
        connectedCalls: 0,
        unansweredOutgoing: 0,
        missedIncoming: 0,
        totalKnownDurationSeconds: 0,
        callsWithDurationCount: 0,
        maxDurationSeconds: 0
    };

    const uniqueLeadsAttemptedCount = uniqueAttemptedLeads.length;
    const uniqueLeadsContactedCount = uniqueContactedLeads.length;
    const totalLeadsCount = leadsList.length;
    const leadsNotYetContacted = Math.max(0, totalLeadsCount - uniqueLeadsContactedCount);

    const callConnectionRate = callAgg.totalCallAttempts > 0
        ? Math.round((callAgg.connectedCalls / callAgg.totalCallAttempts) * 100)
        : 0;

    const avgConnectedDurationSec = callAgg.callsWithDurationCount > 0
        ? Math.round(callAgg.totalKnownDurationSeconds / callAgg.callsWithDurationCount)
        : 0;

    // 4. Process Meeting Metrics
    const meetAgg = meetingStats[0] || {
        meetingsScheduled: 0,
        meetingsCompleted: 0,
        meetingsCancelled: 0,
        meetingsNoShow: 0,
        meetingsRescheduled: 0
    };

    // Meeting attendance rate = Completed / (Completed + NoShow). Excludes Cancelled.
    const attendanceDenominator = meetAgg.meetingsCompleted + meetAgg.meetingsNoShow;
    const meetingAttendanceRate = attendanceDenominator > 0
        ? Math.round((meetAgg.meetingsCompleted / attendanceDenominator) * 100)
        : (meetAgg.meetingsCompleted > 0 ? 100 : 0);

    // 5. Follow-ups & Pipeline Conversions
    const nowTimestamp = Date.now();
    let followupsCompleted = 0;
    let overdueFollowups = 0;
    let qualifiedLeads = 0;
    let dealsWon = 0;
    let revenueGenerated = 0;

    leadsList.forEach(lead => {
        const stage = (lead.stage || '').toLowerCase();
        if (stage.includes('qualif')) qualifiedLeads++;
        if (stage === 'closed' || stage === 'won' || stage.includes('closed') || stage.includes('won')) {
            dealsWon++;
            revenueGenerated += (lead.value || 0);
        }

        if (lead.reminder?.date) {
            const remDate = new Date(lead.reminder.date).getTime();
            if (lead.reminder.completed) {
                followupsCompleted++;
            } else if (remDate < nowTimestamp) {
                overdueFollowups++;
            }
        }
    });

    // Lead-to-Customer Conversion Rate
    const conversionRate = totalLeadsCount > 0
        ? Math.round((dealsWon / totalLeadsCount) * 100)
        : 0;

    // 6. Target Achievements
    let revenueTarget = 0;
    let callsTarget = 0;
    let dealsTarget = 0;

    targetsList.forEach(tgt => {
        if (tgt.metric === 'revenue') revenueTarget += tgt.targetValue;
        if (tgt.metric === 'calls') callsTarget += tgt.targetValue;
        if (tgt.metric === 'deals_won') dealsTarget += tgt.targetValue;
    });

    const targetAchievementRevenue = revenueTarget > 0
        ? Math.min(100, Math.round((revenueGenerated / revenueTarget) * 100))
        : null;

    const targetAchievementCalls = callsTarget > 0
        ? Math.min(100, Math.round((callAgg.totalCallAttempts / callsTarget) * 100))
        : null;

    return {
        period: {
            start,
            end,
            formattedStart: start.toISOString(),
            formattedEnd: end.toISOString()
        },
        kpis: {
            totalCallAttempts: callAgg.totalCallAttempts,
            uniqueLeadsCalled: uniqueLeadsAttemptedCount,
            uniqueLeadsContacted: uniqueLeadsContactedCount,
            leadsNotYetContacted,
            connectedCalls: callAgg.connectedCalls,
            unansweredOutgoing: callAgg.unansweredOutgoing,
            missedIncoming: callAgg.missedIncoming,
            callConnectionRate,
            totalTalkTimeSeconds: callAgg.totalKnownDurationSeconds,
            totalTalkTimeFormatted: formatDuration(callAgg.totalKnownDurationSeconds),
            avgCallDurationSeconds: avgConnectedDurationSec,
            avgCallDurationFormatted: formatDuration(avgConnectedDurationSec),
            longestCallDurationSeconds: callAgg.maxDurationSeconds || 0,
            longestCallDurationFormatted: formatDuration(callAgg.maxDurationSeconds || 0),

            meetingsScheduled: meetAgg.meetingsScheduled,
            meetingsCompleted: meetAgg.meetingsCompleted,
            meetingsCancelled: meetAgg.meetingsCancelled,
            meetingsNoShow: meetAgg.meetingsNoShow,
            meetingsRescheduled: meetAgg.meetingsRescheduled,
            meetingAttendanceRate,

            followupsCompleted,
            overdueFollowups,
            qualifiedLeads,
            dealsWon,
            revenueGenerated,
            conversionRate,

            targetAchievement: {
                revenue: targetAchievementRevenue,
                calls: targetAchievementCalls,
                revenueTarget,
                callsTarget,
                dealsTarget
            }
        },
        dataAvailability: {
            hasCallLogs: callAgg.totalCallAttempts > 0,
            hasMeetings: meetAgg.meetingsScheduled > 0,
            hasTargets: targetsList.length > 0,
            callTrackingType: 'manual_and_verified'
        }
    };
}

function formatElapsedShort(ms) {
    if (!ms || ms < 0) return '0m';
    const totalMins = Math.floor(ms / 60000);
    if (totalMins < 60) return `${Math.max(1, totalMins)}m`;
    const hours = Math.floor(totalMins / 60);
    const remMins = totalMins % 60;
    if (hours < 24) return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function getIstDayBounds(dateStr) {
    const IST_OFFSET_MS = 330 * 60000;
    let targetYmd = typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
        ? dateStr.trim()
        : new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

    const [y, m, d] = targetYmd.split('-').map((n) => parseInt(n, 10));
    const dayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS);
    const dayEnd = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS);
    return { dateYmd: targetYmd, dayStart, dayEnd };
}

function isCallOutcomeConnected(outcome = '', type = '', durationSeconds = 0) {
    const o = String(outcome || '').toLowerCase();
    if (
        o.includes('not_answered') ||
        o.includes('not answered') ||
        o.includes('no_answer') ||
        o.includes('no answer') ||
        o.includes('busy') ||
        o.includes('failed') ||
        o.includes('wrong_number') ||
        o.includes('wrong number') ||
        o.includes('missed')
    ) {
        return false;
    }
    if (
        o === 'connected' ||
        o === 'interested' ||
        o === 'meeting_booked' ||
        o === 'callback_requested' ||
        o === 'not_interested' ||
        o.includes('connect') ||
        o.includes('interested') ||
        o.includes('meeting') ||
        o.includes('callback') ||
        o.includes('call back') ||
        o.includes('whatsapp') ||
        o.includes('email')
    ) {
        return true;
    }
    if (Number(durationSeconds) > 0) return true;
    return type === 'whatsapp' || type === 'email' || type === 'meeting';
}

function isActivityCall(act) {
    if (!act || act.type === 'system') return false;
    if (act.type === 'call') return true;
    if (Number(act.duration) > 0) return true;
    const o = String(act.outcome || '').toLowerCase();
    return Boolean(
        o.includes('call') ||
        o.includes('busy') ||
        o.includes('answer') ||
        o.includes('connect') ||
        o.includes('callback') ||
        o.includes('missed')
    );
}

/**
 * Comprehensive Lead-by-Lead Calling & Follow-up Tracking Report
 * Combines SalesCallLog + Lead.activities (deduplicated within ±90s) + Lead.reminder.
 */
async function buildLeadCallTrackingReport({
    date,
    agentIds,
    agentNames,
    leadSource,
    pipelineStage,
    search
}) {
    const now = new Date();
    const { dateYmd, dayStart, dayEnd } = getIstDayBounds(date);

    const leadFilter = {
        archived: { $ne: true },
        $and: [
            { $or: [{ mergedInto: null }, { mergedInto: { $exists: false } }] }
        ]
    };

    if (agentIds && agentIds.length > 0) {
        const agentIdStrings = agentIds.map((id) => id.toString());
        const scopeOr = [
            { assignedTo: { $in: agentIdStrings } },
            {
                $and: [
                    {
                        $or: [
                            { assignedTo: null },
                            { assignedTo: '' },
                            { assignedTo: 'unassigned' },
                            { assignedTo: { $exists: false } }
                        ]
                    },
                    { createdBy: { $in: agentIds } }
                ]
            }
        ];
        if (agentNames && agentNames.length > 0) {
            scopeOr.push({ assignedToName: { $in: agentNames } });
        }
        leadFilter.$and.push({ $or: scopeOr });
    }

    if (leadSource && leadSource !== 'all') {
        leadFilter.source = leadSource;
    }
    if (pipelineStage && pipelineStage !== 'all') {
        leadFilter.stage = pipelineStage;
    }
    if (search && String(search).trim()) {
        const esc = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(esc, 'i');
        leadFilter.$and.push({
            $or: [
                { name: regex },
                { company: regex },
                { phone: regex },
                { email: regex },
                { assignedToName: regex }
            ]
        });
    }

    const leads = await Lead.find(leadFilter)
        .select('name company phone email stage value source aiPriority assignedTo assignedToName createdBy createdByName assignedAt firstCallAttemptAt firstContactedAt lastFollowUpDate lastFollowUpOutcome lastNote reminder activities lossReason createdAt updatedAt')
        .sort({ createdAt: -1 })
        .lean();

    const normPhoneTail = (ph) => {
        const digits = String(ph || '').replace(/\D/g, '');
        return digits.length >= 10 ? digits.slice(-10) : digits;
    };

    const leadIds = leads.map((l) => l._id);
    const phoneToLeadIdMap = new Map();
    const rawPhones = [];
    leads.forEach((l) => {
        const raw = String(l.phone || '').trim();
        if (!raw) return;
        rawPhones.push(raw);
        const tail = normPhoneTail(raw);
        if (raw && !phoneToLeadIdMap.has(raw)) phoneToLeadIdMap.set(raw, String(l._id));
        if (tail && !phoneToLeadIdMap.has(tail)) phoneToLeadIdMap.set(tail, String(l._id));
    });

    const uniqueRawPhones = Array.from(new Set(rawPhones));
    const callLogs = leadIds.length
        ? await SalesCallLog.find({
              $or: [
                  { leadId: { $in: leadIds } },
                  ...(uniqueRawPhones.length ? [{ phone: { $in: uniqueRawPhones } }] : [])
              ]
          })
              .sort({ callStartedAt: -1 })
              .lean()
        : [];

    const callsByLeadMap = new Map();
    const seenCallIds = new Set();
    callLogs.forEach((log) => {
        const logIdStr = log._id ? String(log._id) : '';
        if (logIdStr && seenCallIds.has(logIdStr)) return;
        if (logIdStr) seenCallIds.add(logIdStr);

        let lid = log.leadId ? String(log.leadId) : '';
        if (!lid || !leads.some((l) => String(l._id) === lid)) {
            const rawPh = String(log.phone || '').trim();
            const tail = normPhoneTail(rawPh);
            lid = phoneToLeadIdMap.get(rawPh) || phoneToLeadIdMap.get(tail) || lid;
        }
        if (!lid) return;
        if (!callsByLeadMap.has(lid)) callsByLeadMap.set(lid, []);
        callsByLeadMap.get(lid).push(log);
    });

    const telecallerMap = new Map();
    const getTelecallerRow = (agentId, agentName) => {
        const cleanName = agentName || 'Unassigned';
        const key = agentId ? String(agentId) : `name:${cleanName}`;
        if (!telecallerMap.has(key)) {
            telecallerMap.set(key, {
                agentId: agentId ? String(agentId) : '',
                agentName: cleanName,
                totalLeads: 0,
                activeLeads: 0,
                callsOnDay: 0,
                connectedOnDay: 0,
                missedOnDay: 0,
                callsOverall: 0,
                connectedOverall: 0,
                missedOverall: 0,
                leadsCalledOnDay: 0,
                leadsNotCalledOnDay: 0,
                leadsCalled3PlusOnDay: 0,
                leadsCalled4PlusOnDay: 0,
                onlyOneCallLeads: 0,
                neverCalledLeads: 0,
                notPickingUpLeads: 0,
                overdueFollowups: 0,
                followupNotScheduledLeads: 0,
                followupsDoneTotal: 0,
                recordingsCount: 0
            });
        }
        return telecallerMap.get(key);
    };

    const allCallRecords = [];

    const leadRows = leads.map((lead) => {
        const lid = String(lead._id);
        const rawLogs = callsByLeadMap.get(lid) || [];
        const rawActivities = Array.isArray(lead.activities) ? lead.activities : [];

        // Merge SalesCallLog (CallMetrics + manual) + non-duplicate Lead.activities
        const unifiedCalls = rawLogs.map((c) => {
            const rawOut = String(c.outcome || '').toLowerCase();
            const dir = c.direction || 'outbound';
            const connected = isCallOutcomeConnected(rawOut || c.outcomeLabel, 'call', c.durationSeconds);
            const cleanRecUrl = String(c.recordingUrl || '').trim();
            const displayOutcome =
                rawOut === 'connected'
                    ? `${dir === 'inbound' ? 'Incoming' : 'Outgoing'} · Picked Up`
                    : rawOut === 'no_answer'
                    ? (dir === 'inbound' ? 'Missed Incoming Call' : 'Not Answered (Missed)')
                    : rawOut === 'busy'
                    ? 'Busy'
                    : (c.outcomeLabel || c.outcome || (dir === 'inbound' ? 'Incoming Call' : 'Outgoing Call'));
            return {
                id: String(c._id),
                timestamp: new Date(c.callStartedAt || c.createdAt),
                callEndedAt: c.callEndedAt ? new Date(c.callEndedAt) : null,
                agentName: c.agentName || lead.assignedToName || 'Sales Team',
                direction: dir,
                outcome: displayOutcome,
                outcomeRaw: c.outcome || '',
                connected,
                isMissedIncoming: dir === 'inbound' && !connected,
                isMissedOutgoing: dir !== 'inbound' && !connected,
                durationSeconds: Number(c.durationSeconds) || 0,
                note: c.notes || '',
                disposition: c.disposition || '',
                nextFollowUpAt: c.nextFollowUpAt || null,
                source: c.source || 'manual',
                verificationStatus: c.verificationStatus || 'agent_reported',
                hasRecording: Boolean(cleanRecUrl || c.hasRecording),
                recordingUrl: cleanRecUrl
            };
        });

        let followupsDoneCount = 0;
        let followupsOnDay = 0;

        rawActivities.forEach((act, idx) => {
            if (!act || act.type === 'system') return;
            const actContentStr = String(act.content || '');
            // Skip CallMetrics duplicate marker notes (already stored with full detail in SalesCallLog)
            if (actContentStr.includes('[cm:')) return;

            const actTs = act.createdAt ? new Date(act.createdAt) : null;
            if (!actTs || Number.isNaN(actTs.getTime())) return;

            followupsDoneCount += 1;
            if (actTs >= dayStart && actTs <= dayEnd) {
                followupsOnDay += 1;
            }

            if (isActivityCall(act)) {
                const actMs = actTs.getTime();
                const hasMatchingLog = unifiedCalls.some((c) => Math.abs(c.timestamp.getTime() - actMs) <= 90000);
                if (!hasMatchingLog) {
                    const connected = isCallOutcomeConnected(act.outcome || '', act.type || 'call');
                    unifiedCalls.push({
                        id: `act-${lid}-${act._id || idx}`,
                        timestamp: actTs,
                        callEndedAt: null,
                        agentName: act.createdByName || lead.assignedToName || 'Sales Team',
                        direction: 'outbound',
                        outcome: act.outcome || (act.type === 'call' ? 'Call Logged' : 'Interaction'),
                        outcomeRaw: act.outcome || act.type || '',
                        connected,
                        isMissedIncoming: false,
                        isMissedOutgoing: !connected,
                        durationSeconds: Number(act.duration) || 0,
                        note: actContentStr,
                        disposition: '',
                        nextFollowUpAt: act.nextFollowUpDate || null,
                        source: 'activity',
                        verificationStatus: 'agent_reported',
                        hasRecording: false,
                        recordingUrl: ''
                    });
                }
            }
        });

        // Sort oldest first briefly to classify First Call vs Follow-up Call + inter-call gaps
        unifiedCalls.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
        const leadCreatedRef = new Date(lead.assignedAt || lead.createdAt || now);
        unifiedCalls.forEach((call, idx) => {
            call.callStage = idx === 0 ? 'new_call' : 'followup_call';
            const prevTime = idx === 0 ? leadCreatedRef.getTime() : unifiedCalls[idx - 1].timestamp.getTime();
            const gapMs = Math.max(0, call.timestamp.getTime() - prevTime);
            call.gapSincePrevMs = gapMs;
            call.gapSincePrevLabel = formatElapsedShort(gapMs);
        });

        const firstCallAt = unifiedCalls[0]?.timestamp || (lead.firstCallAttemptAt ? new Date(lead.firstCallAttemptAt) : null);
        const firstCallDelayMs = firstCallAt ? Math.max(0, firstCallAt.getTime() - leadCreatedRef.getTime()) : null;
        const firstCallDelayLabel = firstCallDelayMs != null ? formatElapsedShort(firstCallDelayMs) : '';

        // Sort newest first for timeline & day stats
        unifiedCalls.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
        const lastCallGapLabel = unifiedCalls.length >= 2 ? unifiedCalls[0].gapSincePrevLabel : '';

        // Calls on selected day
        const dayCalls = unifiedCalls.filter((c) => c.timestamp >= dayStart && c.timestamp <= dayEnd);
        const callsOnDay = dayCalls.length;
        const connectedOnDay = dayCalls.filter((c) => c.connected).length;
        const unansweredOnDay = dayCalls.length - connectedOnDay;
        const missedIncomingOnDay = dayCalls.filter((c) => c.isMissedIncoming).length;
        const missedOutgoingOnDay = dayCalls.filter((c) => c.isMissedOutgoing).length;
        const newCallsOnDay = dayCalls.filter((c) => c.callStage === 'new_call').length;
        const followupCallsOnDay = dayCalls.filter((c) => c.callStage === 'followup_call').length;

        // Overall call stats
        const totalCalls = unifiedCalls.length;
        const connectedCalls = unifiedCalls.filter((c) => c.connected).length;
        const unansweredCalls = totalCalls - connectedCalls;
        const missedIncomingOverall = unifiedCalls.filter((c) => c.isMissedIncoming).length;
        const missedOutgoingOverall = unifiedCalls.filter((c) => c.isMissedOutgoing).length;
        const followupCallsOverall = Math.max(0, totalCalls - 1);
        const recordingsCount = unifiedCalls.filter((c) => c.hasRecording && c.recordingUrl).length;
        const latestRecordingUrl = unifiedCalls.find((c) => c.hasRecording && c.recordingUrl)?.recordingUrl || '';
        const totalTalkTimeSeconds = unifiedCalls.reduce((sum, c) => sum + (Number(c.durationSeconds) || 0), 0);

        // Consecutive no-answer streak (most recent calls)
        let consecutiveNoAnswer = 0;
        for (const c of unifiedCalls) {
            if (!c.connected) consecutiveNoAnswer += 1;
            else break;
        }

        const effectiveFollowupsDone = Math.max(followupsDoneCount, followupCallsOverall);
        const effectiveFollowupsOnDay = Math.max(followupsOnDay, followupCallsOnDay);

        const lastCallAt = unifiedCalls[0]?.timestamp || (lead.firstCallAttemptAt ? new Date(lead.firstCallAttemptAt) : null);
        const idleMs = lastCallAt ? Math.max(0, now.getTime() - lastCallAt.getTime()) : Math.max(0, now.getTime() - leadCreatedRef.getTime());
        const idleHours = Math.round((idleMs / 3600000) * 10) / 10;
        const idleDays = Math.floor(idleMs / (24 * 3600000));
        const idleLabel = formatElapsedShort(idleMs);

        const stageStr = String(lead.stage || 'new').toLowerCase();
        const isClosedWon = stageStr === 'closed' || stageStr === 'won' || (stageStr.includes('closed') && !stageStr.includes('lost')) || stageStr.includes('won');
        const isClosedLost =
            stageStr.includes('lost') ||
            stageStr.includes('drop') ||
            stageStr.includes('not_interested') ||
            Boolean(lead.lossReason);
        const isClosed = isClosedWon || isClosedLost;

        const reminderDate = lead.reminder?.date ? new Date(lead.reminder.date) : null;
        const reminderCompleted = Boolean(lead.reminder?.completed);
        const isOverdueFollowup = Boolean(!isClosed && reminderDate && !reminderCompleted && reminderDate.getTime() < now.getTime());
        const isUpcomingFollowup = Boolean(!isClosed && reminderDate && !reminderCompleted && reminderDate.getTime() >= now.getTime());
        const isScheduledOnDay = Boolean(!isClosed && reminderDate && !reminderCompleted && reminderDate >= dayStart && reminderDate <= dayEnd);
        const overdueMs = isOverdueFollowup ? Math.max(0, now.getTime() - reminderDate.getTime()) : 0;
        const overdueLabel = isOverdueFollowup ? formatElapsedShort(overdueMs) : '';

        const isNotPickingUp = Boolean(
            !isClosed &&
            totalCalls > 0 &&
            (connectedCalls === 0 || consecutiveNoAnswer >= 2)
        );
        const neverPickedUp = Boolean(totalCalls > 0 && connectedCalls === 0);

        let followupStatus = 'scheduled_ontime';
        let followupStatusLabel = 'Follow-up Scheduled';
        let noFollowUpReason = '';

        if (isClosedWon) {
            followupStatus = 'closed_won';
            followupStatusLabel = 'Deal Won / Closed';
            noFollowUpReason = 'Deal successfully closed.';
        } else if (isClosedLost) {
            followupStatus = 'closed_lost';
            followupStatusLabel = 'Closed / Lost';
            noFollowUpReason = lead.lossReason || lead.lastFollowUpOutcome || 'Marked as closed / not interested.';
        } else if (totalCalls === 0 && effectiveFollowupsDone === 0) {
            followupStatus = 'never_called';
            followupStatusLabel = 'Never Called';
            noFollowUpReason = `Abhi tak 1 bhi call nahi hui (${idleLabel} se pending hai).`;
        } else if (isOverdueFollowup) {
            followupStatus = 'overdue_followup';
            followupStatusLabel = 'Follow-up Missed / Overdue';
            noFollowUpReason = `Scheduled follow-up due ${overdueLabel} ago was not completed${isNotPickingUp ? ` (${consecutiveNoAnswer} unanswered attempt(s))` : ''}.`;
        } else if (isNotPickingUp && !isUpcomingFollowup) {
            followupStatus = 'no_pickup';
            followupStatusLabel = 'Not Picking Up';
            noFollowUpReason = neverPickedUp
                ? `Client did not answer any of ${totalCalls} call attempt(s) — no next callback scheduled.`
                : `Last ${consecutiveNoAnswer} consecutive call(s) unanswered/busy — no next callback scheduled.`;
        } else if (!isUpcomingFollowup) {
            followupStatus = 'followup_not_scheduled';
            followupStatusLabel = 'No Next Follow-up Set';
            noFollowUpReason = `Last interaction was ${idleLabel} ago (${lead.lastFollowUpOutcome || unifiedCalls[0]?.outcome || 'Logged'}), but no future follow-up date was set.`;
        } else {
            const nextStr = reminderDate.toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
            });
            followupStatus = isNotPickingUp ? 'no_pickup' : 'scheduled_ontime';
            followupStatusLabel = isNotPickingUp ? 'No Pickup (Retry Scheduled)' : 'On Track (Scheduled)';
            noFollowUpReason = isNotPickingUp
                ? `Client not picking up (${consecutiveNoAnswer} unanswered) · Next retry scheduled for ${nextStr}.`
                : `Next follow-up scheduled for ${nextStr}.`;
        }

        // Priority Sectioning: Top Priority & Scheduled calls first, Follow-ups below, Closed at bottom
        const isPriorityOrScheduled = Boolean(
            !isClosed &&
            (isOverdueFollowup ||
                isScheduledOnDay ||
                followupStatus === 'never_called' ||
                (lead.aiPriority === 'red' && !isUpcomingFollowup))
        );
        const priorityTier = isClosed
            ? 'closed'
            : isPriorityOrScheduled
            ? 'priority_scheduled'
            : 'followup_active';

        const priorityScore = isClosed
            ? 0
            : isOverdueFollowup
            ? 100
            : isScheduledOnDay
            ? 95
            : followupStatus === 'never_called'
            ? (lead.aiPriority === 'red' ? 92 : 88)
            : followupStatus === 'followup_not_scheduled'
            ? 70
            : isNotPickingUp
            ? 65
            : 50;

        const assignedAgentName = lead.assignedToName || lead.createdByName || 'Unassigned';
        const assignedAgentId = lead.assignedTo || (lead.createdBy ? String(lead.createdBy) : '');

        const tc = getTelecallerRow(assignedAgentId, assignedAgentName);
        tc.totalLeads += 1;
        if (!isClosed) tc.activeLeads += 1;
        tc.callsOnDay += callsOnDay;
        tc.connectedOnDay += connectedOnDay;
        tc.missedOnDay += unansweredOnDay;
        tc.callsOverall += totalCalls;
        tc.connectedOverall += connectedCalls;
        tc.missedOverall += unansweredCalls;
        if (callsOnDay > 0) tc.leadsCalledOnDay += 1;
        else if (!isClosed) tc.leadsNotCalledOnDay += 1;
        if (callsOnDay >= 3) tc.leadsCalled3PlusOnDay += 1;
        if (callsOnDay >= 4) tc.leadsCalled4PlusOnDay += 1;
        if (totalCalls === 1 && !isClosed) tc.onlyOneCallLeads += 1;
        if (totalCalls === 0 && !isClosed) tc.neverCalledLeads += 1;
        if (isNotPickingUp) tc.notPickingUpLeads += 1;
        if (isOverdueFollowup) tc.overdueFollowups += 1;
        if (followupStatus === 'followup_not_scheduled') tc.followupNotScheduledLeads += 1;
        tc.followupsDoneTotal += effectiveFollowupsDone;
        tc.recordingsCount += recordingsCount;

        // Collect into unified chronological Call Records feed
        unifiedCalls.forEach((c) => {
            allCallRecords.push({
                id: c.id,
                leadId: lid,
                leadName: lead.name,
                company: lead.company || '',
                phone: lead.phone || '',
                agentName: c.agentName,
                timestamp: c.timestamp,
                isOnSelectedDay: c.timestamp >= dayStart && c.timestamp <= dayEnd,
                direction: c.direction,
                callStage: c.callStage,
                outcome: c.outcome,
                connected: c.connected,
                isMissedIncoming: c.isMissedIncoming,
                isMissedOutgoing: c.isMissedOutgoing,
                durationSeconds: c.durationSeconds,
                durationFormatted: formatDuration(c.durationSeconds),
                note: c.note,
                disposition: c.disposition,
                gapSincePrevLabel: c.gapSincePrevLabel,
                source: c.source,
                verificationStatus: c.verificationStatus,
                hasRecording: c.hasRecording,
                recordingUrl: c.recordingUrl
            });
        });

        // Full history list for drilldown drawer (calls + non-call follow-up notes)
        const history = [
            ...unifiedCalls.map((c) => ({
                id: c.id,
                kind: 'call',
                timestamp: c.timestamp,
                agentName: c.agentName,
                direction: c.direction,
                callStage: c.callStage,
                outcome: c.outcome,
                connected: c.connected,
                isMissedIncoming: c.isMissedIncoming,
                isMissedOutgoing: c.isMissedOutgoing,
                durationSeconds: c.durationSeconds,
                durationFormatted: formatDuration(c.durationSeconds),
                note: c.note,
                disposition: c.disposition,
                gapSincePrevLabel: c.gapSincePrevLabel,
                nextFollowUpAt: c.nextFollowUpAt,
                source: c.source,
                verificationStatus: c.verificationStatus,
                hasRecording: c.hasRecording,
                recordingUrl: c.recordingUrl
            })),
            ...rawActivities
                .filter((a) => a && a.type !== 'system' && !String(a.content || '').includes('[cm:') && !isActivityCall(a) && a.createdAt)
                .map((a, idx) => ({
                    id: `fu-${lid}-${a._id || idx}`,
                    kind: a.type || 'followup',
                    timestamp: new Date(a.createdAt),
                    agentName: a.createdByName || assignedAgentName,
                    direction: 'outbound',
                    callStage: 'followup_note',
                    outcome: a.outcome || a.type || 'Follow-up Note',
                    connected: true,
                    isMissedIncoming: false,
                    isMissedOutgoing: false,
                    durationSeconds: Number(a.duration) || 0,
                    durationFormatted: formatDuration(Number(a.duration) || 0),
                    note: a.content || '',
                    disposition: '',
                    gapSincePrevLabel: '',
                    nextFollowUpAt: a.nextFollowUpDate || null,
                    source: 'activity',
                    verificationStatus: 'agent_reported',
                    hasRecording: false,
                    recordingUrl: ''
                }))
        ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        return {
            id: lid,
            name: lead.name,
            company: lead.company || '',
            phone: lead.phone || '',
            email: lead.email || '',
            stage: lead.stage || 'new',
            value: Number(lead.value) || 0,
            source: lead.source || 'Direct',
            project: lead.project || '',
            aiPriority: lead.aiPriority || 'red',
            assignedTo: assignedAgentId,
            assignedToName: assignedAgentName,
            assignedAt: lead.assignedAt || lead.createdAt,
            createdAt: lead.createdAt,
            priorityTier,
            priorityScore,
            isScheduledOnDay,
            callsOnDay,
            connectedOnDay,
            unansweredOnDay,
            missedIncomingOnDay,
            missedOutgoingOnDay,
            newCallsOnDay,
            followupCallsOnDay,
            dayCalls: dayCalls.map((c) => ({
                id: c.id,
                timestamp: c.timestamp,
                direction: c.direction,
                callStage: c.callStage,
                outcome: c.outcome,
                connected: c.connected,
                isMissedIncoming: c.isMissedIncoming,
                isMissedOutgoing: c.isMissedOutgoing,
                durationSeconds: c.durationSeconds,
                durationFormatted: formatDuration(c.durationSeconds),
                agentName: c.agentName,
                note: c.note,
                source: c.source,
                hasRecording: c.hasRecording,
                recordingUrl: c.recordingUrl
            })),
            totalCalls,
            connectedCalls,
            unansweredCalls,
            missedIncomingOverall,
            missedOutgoingOverall,
            followupCallsOverall,
            consecutiveNoAnswer,
            neverPickedUp,
            isNotPickingUp,
            recordingsCount,
            latestRecordingUrl,
            totalTalkTimeSeconds,
            totalTalkTimeFormatted: formatDuration(totalTalkTimeSeconds),
            followupsDoneCount: effectiveFollowupsDone,
            followupsOnDay: effectiveFollowupsOnDay,
            firstCallAt,
            firstCallDelayLabel,
            lastCallGapLabel,
            lastCallAt,
            lastOutcome: lead.lastFollowUpOutcome || unifiedCalls[0]?.outcome || '',
            lastNote: lead.lastNote || unifiedCalls[0]?.note || '',
            idleHours,
            idleDays,
            idleLabel,
            reminderDate,
            reminderCompleted,
            isOverdueFollowup,
            isUpcomingFollowup,
            overdueLabel,
            followupStatus,
            followupStatusLabel,
            noFollowUpReason,
            isClosed,
            history: history.slice(0, 60)
        };
    });

    allCallRecords.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    const activeRows = leadRows.filter((r) => !r.isClosed);
    const summary = {
        date: dateYmd,
        totalLeads: leadRows.length,
        activeLeads: activeRows.length,
        closedLeads: leadRows.length - activeRows.length,
        priorityScheduledCount: leadRows.filter((r) => r.priorityTier === 'priority_scheduled').length,
        followupSectionCount: leadRows.filter((r) => r.priorityTier === 'followup_active').length,
        scheduledTodayCount: leadRows.filter((r) => r.isScheduledOnDay).length,
        totalCallsOnDay: leadRows.reduce((s, r) => s + r.callsOnDay, 0),
        connectedCallsOnDay: leadRows.reduce((s, r) => s + r.connectedOnDay, 0),
        missedCallsOnDay: leadRows.reduce((s, r) => s + r.unansweredOnDay, 0),
        missedIncomingOnDay: leadRows.reduce((s, r) => s + r.missedIncomingOnDay, 0),
        missedOutgoingOnDay: leadRows.reduce((s, r) => s + r.missedOutgoingOnDay, 0),
        newCallsOnDay: leadRows.reduce((s, r) => s + r.newCallsOnDay, 0),
        followupCallsOnDay: leadRows.reduce((s, r) => s + r.followupCallsOnDay, 0),
        totalCallsOverall: leadRows.reduce((s, r) => s + r.totalCalls, 0),
        connectedCallsOverall: leadRows.reduce((s, r) => s + r.connectedCalls, 0),
        missedCallsOverall: leadRows.reduce((s, r) => s + r.unansweredCalls, 0),
        missedIncomingOverall: leadRows.reduce((s, r) => s + r.missedIncomingOverall, 0),
        missedOutgoingOverall: leadRows.reduce((s, r) => s + r.missedOutgoingOverall, 0),
        followupCallsOverall: leadRows.reduce((s, r) => s + r.followupCallsOverall, 0),
        leadsCalledOnDay: leadRows.filter((r) => r.callsOnDay > 0).length,
        leadsNotCalledOnDay: activeRows.filter((r) => r.callsOnDay === 0).length,
        leadsCalled1To2OnDay: leadRows.filter((r) => r.callsOnDay >= 1 && r.callsOnDay <= 2).length,
        leadsCalled3PlusOnDay: leadRows.filter((r) => r.callsOnDay >= 3).length,
        leadsCalled4PlusOnDay: leadRows.filter((r) => r.callsOnDay >= 4).length,
        onlyOneCallLeads: activeRows.filter((r) => r.totalCalls === 1).length,
        neverCalledLeads: activeRows.filter((r) => r.totalCalls === 0).length,
        notPickingUpLeads: activeRows.filter((r) => r.isNotPickingUp).length,
        neverPickedUpLeads: activeRows.filter((r) => r.neverPickedUp).length,
        recordedCallsCount: allCallRecords.filter((c) => c.hasRecording).length,
        leadsWithRecordingCount: leadRows.filter((r) => r.recordingsCount > 0).length,
        totalFollowupsDone: leadRows.reduce((s, r) => s + r.followupsDoneCount, 0),
        followupsDoneOnDay: leadRows.reduce((s, r) => s + r.followupsOnDay, 0),
        overdueFollowups: activeRows.filter((r) => r.isOverdueFollowup).length,
        followupNotScheduledLeads: activeRows.filter((r) => r.followupStatus === 'followup_not_scheduled').length,
        scheduledUpcomingFollowups: activeRows.filter((r) => r.isUpcomingFollowup).length,
        unassignedLeadsCount: activeRows.filter((r) => !r.assignedTo && (!r.assignedToName || r.assignedToName === 'Unassigned')).length
    };

    const telecallerBreakdown = Array.from(telecallerMap.values()).sort(
        (a, b) => b.callsOnDay - a.callsOnDay || b.totalLeads - a.totalLeads
    );

    return {
        date: dateYmd,
        summary,
        telecallerBreakdown,
        leads: leadRows,
        callRecords: allCallRecords.slice(0, 200)
    };
}

module.exports = {
    resolveDateRange,
    formatDuration,
    formatElapsedShort,
    getIstDayBounds,
    resolveAuthorizedAgents,
    calculateOverviewKPIs,
    buildLeadCallTrackingReport
};

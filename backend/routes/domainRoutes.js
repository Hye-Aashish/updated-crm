const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Domain = require('../models/Domain');
const Invoice = require('../models/Invoice');
const { protect, checkPermission } = require('../middleware/authMiddleware');
const { applyCreatorScope, assertCreatorAccess } = require('../utils/dataScope');
const { syncDomainToGoogle, cancelDomainFromGoogle } = require('../services/crmCalendarSync');

// Helper: generate next invoice number
const getNextInvoiceNumber = async () => {
    const last = await Invoice.findOne().sort({ createdAt: -1 }).select('invoiceNumber');
    if (!last || !last.invoiceNumber) return 'INV-001';
    const num = parseInt(last.invoiceNumber.replace(/\D/g, ''), 10) || 0;
    return `INV-${String(num + 1).padStart(3, '0')}`;
};

// GET Domain & Hosting stats summary
router.get('/stats/summary', protect, checkPermission('domains', 'view'), async (req, res, next) => {
    try {
        let baseFilter = {};
        if (req.user.role === 'client') {
            if (!req.user.clientId || !mongoose.Types.ObjectId.isValid(req.user.clientId)) {
                return res.json({ total: 0, active: 0, expiringSoon: 0, expired: 0, totalCost: 0 });
            }
            baseFilter = { clientId: new mongoose.Types.ObjectId(String(req.user.clientId)) };
        } else {
            baseFilter = await applyCreatorScope({}, req.user, 'domains');
        }

        const [total, active, expiringSoon, expired] = await Promise.all([
            Domain.countDocuments(baseFilter),
            Domain.countDocuments({ ...baseFilter, status: 'active' }),
            Domain.countDocuments({ ...baseFilter, status: 'expiring-soon' }),
            Domain.countDocuments({ ...baseFilter, status: 'expired' })
        ]);

        const costPipeline = [];
        if (Object.keys(baseFilter).length > 0) costPipeline.push({ $match: baseFilter });
        costPipeline.push({ $group: { _id: null, total: { $sum: '$amount' } } });
        const totalCostResult = await Domain.aggregate(costPipeline);

        res.json({
            total,
            active,
            expiringSoon,
            expired,
            totalCost: totalCostResult[0]?.total || 0
        });
    } catch (err) {
        next(err);
    }
});

// GET all domains
router.get('/', protect, checkPermission('domains', 'view'), async (req, res, next) => {
    try {
        let filter = {};
        if (req.user.role === 'client') {
            filter = { clientId: req.user.clientId };
        } else {
            filter = await applyCreatorScope({}, req.user, 'domains');
        }
        const domains = await Domain.find(filter)
            .populate('projectId', 'name status')
            .populate('clientId', 'name email company')
            .populate('invoices', 'invoiceNumber total status date')
            .sort({ expiryDate: 1 });
        res.json(domains);
    } catch (err) {
        next(err);
    }
});

// CREATE domain
router.post('/', protect, checkPermission('domains', 'create'), async (req, res, next) => {
    try {
        if (req.user.role === 'client') {
            return res.status(403).json({ message: 'Clients cannot create Domain/Hosting entries' });
        }

        const { domainName, type, provider, clientId, projectId, purchaseDate, expiryDate, amount, autoRenew, notes } = req.body;

        if (!domainName || !provider || !clientId || !purchaseDate || !expiryDate || !amount) {
            return res.status(400).json({ message: 'Please fill all required fields' });
        }

        const domainRecord = new Domain({
            domainName,
            type: type || 'domain',
            provider,
            clientId,
            projectId: projectId || null,
            purchaseDate: new Date(purchaseDate),
            expiryDate: new Date(expiryDate),
            amount: parseFloat(amount),
            autoRenew: Boolean(autoRenew),
            notes: notes || '',
            createdBy: req.user._id
        });

        const saved = await domainRecord.save();

        const populated = await Domain.findById(saved._id)
            .populate('projectId', 'name status')
            .populate('clientId', 'name email company');

        void syncDomainToGoogle(populated, req.user, 'created').catch(() => {});
        return res.status(201).json(populated);
    } catch (err) {
        if (err.name === 'ValidationError') {
            const msg = Object.values(err.errors).map(e => e.message).join(', ');
            return res.status(400).json({ message: msg });
        }
        next(err);
    }
});

// GET single domain
router.get('/:id', protect, async (req, res, next) => {
    try {
        const domainRecord = await Domain.findById(req.params.id)
            .populate('projectId', 'name status')
            .populate('clientId', 'name email phone company')
            .populate('invoices', 'invoiceNumber total status date dueDate type');
        if (!domainRecord) return res.status(404).json({ message: 'Record not found' });
        const access = await assertCreatorAccess(req.user, domainRecord, 'domains', {
            clientCheck: (user, doc) => {
                const own = user.clientId?.toString?.() || '';
                const recClientId = doc.clientId?._id?.toString?.() || doc.clientId?.toString?.() || '';
                return !!own && own === recClientId;
            }
        });
        if (!access.ok) return res.status(access.status).json({ message: access.message });
        res.json(domainRecord);
    } catch (err) {
        next(err);
    }
});

// UPDATE domain
router.put('/:id', protect, checkPermission('domains', 'edit'), async (req, res, next) => {
    try {
        if (req.user.role === 'client') {
            return res.status(403).json({ message: 'Not authorized' });
        }
        const existing = await Domain.findById(req.params.id);
        if (!existing) return res.status(404).json({ message: 'Record not found' });
        const access = await assertCreatorAccess(req.user, existing, 'domains');
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const allowedFields = [
            'domainName', 'type', 'provider', 'clientId', 'projectId',
            'purchaseDate', 'expiryDate', 'amount', 'status', 'autoRenew', 'notes'
        ];
        const safeUpdate = { updatedAt: new Date() };
        for (const field of allowedFields) {
            if (req.body[field] !== undefined) safeUpdate[field] = req.body[field];
        }
        const updated = await Domain.findByIdAndUpdate(req.params.id, safeUpdate, { new: true, runValidators: true })
            .populate('projectId', 'name status')
            .populate('clientId', 'name email company')
            .populate('invoices', 'invoiceNumber total status date');
        if (!updated) return res.status(404).json({ message: 'Record not found' });
        void syncDomainToGoogle(updated, req.user, 'updated').catch(() => {});
        res.json(updated);
    } catch (err) {
        next(err);
    }
});

// DELETE domain
router.delete('/:id', protect, checkPermission('domains', 'delete'), async (req, res, next) => {
    try {
        if (req.user.role === 'client') {
            return res.status(403).json({ message: 'Not authorized' });
        }
        const existing = await Domain.findById(req.params.id);
        if (!existing) return res.status(404).json({ message: 'Record not found' });
        const access = await assertCreatorAccess(req.user, existing, 'domains');
        if (!access.ok) return res.status(access.status).json({ message: access.message });
        await Domain.findByIdAndDelete(req.params.id);
        void cancelDomainFromGoogle(req.params.id, req.user).catch(() => {});
        res.json({ message: 'Record deleted successfully' });
    } catch (err) {
        next(err);
    }
});

// GENERATE Domain Invoice
router.post('/:id/generate-invoice', protect, checkPermission('domains', 'edit'), async (req, res, next) => {
    try {
        if (req.user.role === 'client') {
            return res.status(403).json({ message: 'Not authorized' });
        }
        const domainRecord = await Domain.findById(req.params.id)
            .populate('clientId', 'name email')
            .populate('projectId', 'name');
        if (!domainRecord) return res.status(404).json({ message: 'Record not found' });

        const { dueDate, note, taxPercentage = 0 } = req.body;
        const invoiceNumber = await getNextInvoiceNumber();
        const today = new Date();

        const typeLabel = domainRecord.type === 'hosting' ? 'Hosting' : domainRecord.type === 'domain' ? 'Domain' : 'Domain & Hosting';

        const lineItems = [{
            name: `${typeLabel} Renewal - ${domainRecord.domainName}`,
            quantity: 1,
            rate: domainRecord.amount,
            taxPercentage: parseFloat(taxPercentage) || 0
        }];
        if (note) {
            lineItems.push({ name: note, quantity: 1, rate: 0, taxPercentage: 0 });
        }

        const tax = lineItems.reduce((sum, item) => sum + (item.rate * item.quantity * (item.taxPercentage / 100)), 0);
        const total = domainRecord.amount + tax;

        const invoice = new Invoice({
            invoiceNumber,
            clientId: domainRecord.clientId._id,
            projectId: domainRecord.projectId ? domainRecord.projectId._id : domainRecord.clientId._id, // fallback
            type: 'domain',
            status: 'pending',
            lineItems,
            subtotal: domainRecord.amount,
            tax,
            total,
            date: today,
            dueDate: dueDate ? new Date(dueDate) : new Date(today.getTime() + 15 * 24 * 60 * 60 * 1000),
        });

        const savedInvoice = await invoice.save();
        domainRecord.invoices.push(savedInvoice._id);
        domainRecord.lastInvoiceDate = today;
        await domainRecord.save();

        res.status(201).json({ success: true, invoice: savedInvoice, message: 'Invoice generated!' });
    } catch (err) {
        next(err);
    }
});

// RENEW domain
router.post('/:id/renew', protect, checkPermission('domains', 'edit'), async (req, res, next) => {
    try {
        if (req.user.role === 'client') {
            return res.status(403).json({ message: 'Not authorized' });
        }
        const domainRecord = await Domain.findById(req.params.id);
        if (!domainRecord) return res.status(404).json({ message: 'Record not found' });

        const { newExpiryDate, amount, note, generateInvoice, taxPercentage = 0 } = req.body;
        if (!newExpiryDate) return res.status(400).json({ message: 'New expiry date is required' });

        const renewedAt = new Date();
        const renewalAmount = amount ? parseFloat(amount) : domainRecord.amount;

        const renewalEntry = {
            renewedAt,
            newExpiryDate: new Date(newExpiryDate),
            amount: renewalAmount,
            note: note || ''
        };

        if (generateInvoice) {
            const invoiceNumber = await getNextInvoiceNumber();
            const taxAmt = renewalAmount * ((parseFloat(taxPercentage) || 0) / 100);

            const invoice = new Invoice({
                invoiceNumber,
                clientId: domainRecord.clientId,
                projectId: domainRecord.projectId || domainRecord.clientId,
                type: 'domain',
                status: 'pending',
                lineItems: [{
                    name: `Renewal - ${domainRecord.domainName}`,
                    quantity: 1,
                    rate: renewalAmount,
                    taxPercentage: parseFloat(taxPercentage) || 0
                }],
                subtotal: renewalAmount,
                tax: taxAmt,
                total: renewalAmount + taxAmt,
                date: renewedAt,
                dueDate: new Date(renewedAt.getTime() + 15 * 24 * 60 * 60 * 1000)
            });

            const savedInvoice = await invoice.save();
            domainRecord.invoices.push(savedInvoice._id);
            domainRecord.lastInvoiceDate = renewedAt;
            renewalEntry.invoiceId = savedInvoice._id;
        }

        domainRecord.renewals.push(renewalEntry);
        domainRecord.expiryDate = new Date(newExpiryDate);
        domainRecord.amount = renewalAmount; // Update the main current tracked amount

        const updated = await domainRecord.save();
        void syncDomainToGoogle(updated, req.user, 'updated').catch(() => {});
        res.json({ message: 'Successfully renewed', record: updated });
    } catch (err) {
        next(err);
    }
});

module.exports = router;

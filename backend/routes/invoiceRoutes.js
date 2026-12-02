const express = require('express');
const router = express.Router();
const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const Project = require('../models/Project');
const sendEmail = require('../utils/sendEmail');
const { protect, authorize, checkPermission } = require('../middleware/authMiddleware');
const { assertInvoiceAccess } = require('../utils/assertAccess');
const { applyCreatorScope, canViewAllRecords } = require('../utils/dataScope');
const { timingSafeEqualStr } = require('../utils/securityHelpers');
const { syncInvoiceToGoogle, cancelInvoiceFromGoogle } = require('../services/crmCalendarSync');
const axios = require('axios');
const crypto = require('crypto');

// GET all invoices
router.get('/', protect, checkPermission('invoices', 'view'), async (req, res) => {
    try {
        let filter = {};
        if (req.user.role === 'client') {
            filter = { clientId: req.user.clientId };
        } else if (!(await canViewAllRecords(req.user, 'invoices'))) {
            const userId = req.user._id.toString();
            const myClients = await Client.find({ assignedTo: userId }).select('_id');
            const myClientIds = myClients.map(c => c._id.toString());
            const myProjects = await Project.find({
                $or: [{ pmId: userId }, { members: userId }]
            }).select('_id');
            const myProjectIds = myProjects.map(p => p._id.toString());

            // Own creations + invoices tied to assigned clients/projects
            filter = await applyCreatorScope({}, req.user, 'invoices', {
                extraOr: [
                    { clientId: { $in: myClientIds } },
                    { projectId: { $in: myProjectIds } }
                ]
            });
        }
        const invoices = await Invoice.find(filter).sort({ createdAt: -1 });
        res.json(invoices);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// GET single invoice (Public View for Clients without CRM login)
router.get('/public/:id', async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

        // Public view: minimal client fields only (no phone/address dump)
        const client = await Client.findById(invoice.clientId).select('name company');
        let project = null;
        if (invoice.projectId) {
            project = await Project.findById(invoice.projectId).select('name');
        } else if (invoice.clientProductId) {
            const ClientProduct = require('../models/ClientProduct');
            project = await ClientProduct.findById(invoice.clientProductId).populate('product', 'name');
            if (project) {
                project = { _id: project._id, name: project.product?.name || 'Digital Product', isDigitalProduct: true };
            }
        }

        res.json({
            _id: invoice._id,
            invoiceNumber: invoice.invoiceNumber,
            status: invoice.status,
            currency: invoice.currency,
            lineItems: invoice.lineItems,
            subtotal: invoice.subtotal,
            tax: invoice.tax,
            total: invoice.total,
            amountPaid: invoice.amountPaid,
            date: invoice.date,
            dueDate: invoice.dueDate,
            termsAndConditions: invoice.termsAndConditions,
            client,
            project,
            isPublicView: true
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// GET single invoice (Authenticated)
router.get('/:id', protect, checkPermission('invoices', 'view'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        // Get Client & Project details to return with invoice
        const client = await Client.findById(invoice.clientId);
        let project = null;
        if (invoice.projectId) {
            project = await Project.findById(invoice.projectId);
        } else if (invoice.clientProductId) {
            const ClientProduct = require('../models/ClientProduct');
            project = await ClientProduct.findById(invoice.clientProductId).populate('product', 'name');
            if (project) {
                project = { _id: project._id, name: project.product?.name || 'Digital Product', isDigitalProduct: true };
            }
        }

        res.json({
            ...invoice._doc,
            client,
            project
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// CREATE a new invoice
router.post('/', protect, checkPermission('invoices', 'create'), async (req, res) => {
    const invoice = new Invoice({
        invoiceNumber: req.body.invoiceNumber,
        clientId: req.body.clientId,
        projectId: req.body.projectId,
        clientProductId: req.body.clientProductId,
        type: req.body.type,
        billingInfo: req.body.billingInfo,
        currency: req.body.currency,
        status: req.body.status,
        lineItems: req.body.lineItems,
        subtotal: req.body.subtotal,
        tax: req.body.tax,
        total: req.body.total,
        date: req.body.date,
        dueDate: req.body.dueDate,
        paidDate: req.body.paidDate,
        autoSend: req.body.autoSend,
        frequency: req.body.frequency,
        termsAndConditions: req.body.termsAndConditions,
        createdBy: req.user._id
    });

    try {
        const newInvoice = await invoice.save();

        if (req.body.autoSend) {
            try {
                const client = await Client.findById(newInvoice.clientId);
                if (client && client.email) {
                    const Setting = require('../models/Setting');
                    const settings = await Setting.findOne({ type: 'general' });
                    const companyProfile = settings?.companyProfile || {};
                    const currency = companyProfile.currency || 'INR';
                    let locale = 'en-US';
                    if (currency === 'INR') {
                        locale = 'en-IN';
                    } else if (currency === 'EUR') {
                        locale = 'de-DE';
                    } else if (currency === 'GBP') {
                        locale = 'en-GB';
                    } else if (currency === 'JPY') {
                        locale = 'ja-JP';
                    } else if (currency === 'CNY') {
                        locale = 'zh-CN';
                    } else if (currency === 'CAD') {
                        locale = 'en-CA';
                    } else if (currency === 'AUD') {
                        locale = 'en-AU';
                    } else if (currency === 'SGD') {
                        locale = 'en-SG';
                    } else if (currency === 'NZD') {
                        locale = 'en-NZ';
                    }
                    const formatting = new Intl.NumberFormat(locale, { style: 'currency', currency: currency });

                    let pdfBuffer = null;
                    try {
                        const generateInvoicePDF = require('../utils/generateInvoicePDF');
                        pdfBuffer = await generateInvoicePDF(newInvoice, client, companyProfile, settings);
                    } catch (pdfErr) {
                        console.error('PDF generation failed:', pdfErr.message);
                    }

                    const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
                    const invoicePageUrl = `${frontendBase}/invoices/${newInvoice._id}`;

                    const message = `
                        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08);">
                            <div style="background: #0047AB; padding: 32px 40px; text-align: center;">
                                <h1 style="color: white; margin: 0; font-size: 26px; font-weight: 800;">${companyProfile.name || 'NEXPRISM'}</h1>
                                <p style="color: rgba(255,255,255,0.7); margin: 6px 0 0; font-size: 13px;">Invoice #${newInvoice.invoiceNumber}</p>
                            </div>
                            <div style="padding: 36px 40px;">
                                <p style="color: #0f172a; font-size: 16px; margin: 0 0 16px;">Dear <strong>${client.name}</strong>,</p>
                                <p style="color: #475569; line-height: 1.6; margin: 0 0 28px;">Please find your invoice <strong>#${newInvoice.invoiceNumber}</strong> attached to this email as a PDF. You can also view and pay online using the button below.</p>
                                <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 24px; margin-bottom: 28px;">
                                    <table style="width: 100%; border-collapse: collapse;">
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748b; font-size: 14px;">Invoice Date</td>
                                            <td style="padding: 6px 0; text-align: right; color: #0f172a; font-weight: 600;">${new Date(newInvoice.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748b; font-size: 14px;">Due Date</td>
                                            <td style="padding: 6px 0; text-align: right; color: #dc2626; font-weight: 600;">${new Date(newInvoice.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                                        </tr>
                                        <tr><td colspan="2" style="border-top: 1px solid #e2e8f0; padding-top: 10px;"></td></tr>
                                        <tr>
                                            <td style="color: #0f172a; font-size: 18px; font-weight: 800;">Total Due</td>
                                            <td style="text-align: right; color: #0047AB; font-size: 22px; font-weight: 800;">${formatting.format(newInvoice.total)}</td>
                                        </tr>
                                    </table>
                                </div>
                                <div style="text-align: center; margin-bottom: 24px;">
                                    <a href="${invoicePageUrl}" style="display: inline-block; background: #0047AB; color: white; padding: 14px 36px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 16px;">View &amp; Pay Invoice &rarr;</a>
                                </div>
                                <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin-bottom: 24px; text-align: left; border: 1px solid #e2e8f0;">
                                    <p style="color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase; margin: 0 0 8px;">Terms & Conditions</p>
                                    <p style="color: #475569; font-size: 13px; margin: 0; line-height: 1.5; white-space: pre-wrap;">${newInvoice.termsAndConditions || settings?.billing?.termsAndConditions || 'Thank you for your business. Payment is expected within due date.'}</p>
                                </div>
                                <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">Or visit: <a href="${invoicePageUrl}" style="color: #0047AB;">${invoicePageUrl}</a></p>
                            </div>
                            <div style="background: #0f172a; padding: 20px 40px; text-align: center;">
                                <p style="color: #64748b; font-size: 12px; margin: 0;">Thank you for your business!</p>
                                ${companyProfile.email ? `<p style="color: #475569; font-size: 12px; margin: 6px 0 0;">${companyProfile.email}</p>` : ''}
                            </div>
                        </div>
                    `;

                    await sendEmail({
                        to: client.email,
                        subject: `Invoice #${newInvoice.invoiceNumber} from Nexprism - ${formatting.format(newInvoice.total)}`,
                        html: message,
                        ...(pdfBuffer && {
                            attachments: [{
                                filename: `Invoice-${newInvoice.invoiceNumber}.pdf`,
                                content: pdfBuffer,
                                contentType: 'application/pdf'
                            }]
                        })
                    });
                }
            } catch (emailErr) {
                console.error("Auto-send failed:", emailErr);
            }
        }

        void syncInvoiceToGoogle(newInvoice, req.user, 'created').catch(() => {});
        res.status(201).json(newInvoice);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// UPDATE an invoice
router.put('/:id', protect, checkPermission('invoices', 'edit'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

        // RBAC Check
        if (req.user.role === 'client') {
            if (invoice.clientId !== req.user.clientId) {
                return res.status(403).json({ message: 'Not authorized' });
            }
        } else if (req.user.role !== 'admin' && req.user.role !== 'owner') {
            const userId = req.user._id.toString();
            const client = await Client.findById(invoice.clientId);
            const project = invoice.projectId ? await Project.findById(invoice.projectId) : null;

            const isClientOwner = client && client.assignedTo === userId;
            const isPM = project && project.pmId === userId;

            if (!isClientOwner && !isPM) {
                return res.status(403).json({ message: 'Not authorized to update this invoice' });
            }
        }

        // Whitelist allowed update fields
        const allowed = ['invoiceNumber', 'clientId', 'projectId', 'clientProductId', 'type', 'billingInfo', 'currency', 'status', 'lineItems', 'subtotal', 'tax', 'total', 'date', 'dueDate', 'paidDate', 'termsAndConditions', 'autoSend', 'frequency'];
        const updateData = {};
        allowed.forEach(key => { if (req.body[key] !== undefined) updateData[key] = req.body[key]; });
        const updatedInvoice = await Invoice.findByIdAndUpdate(req.params.id, updateData, { new: true });
        void syncInvoiceToGoogle(updatedInvoice, req.user, 'updated').catch(() => {});
        res.json(updatedInvoice);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// DELETE an invoice
router.delete('/:id', protect, checkPermission('invoices', 'delete'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });
        await Invoice.findByIdAndDelete(req.params.id);
        void cancelInvoiceFromGoogle(req.params.id, req.user).catch(() => {});
        res.json({ message: 'Invoice deleted' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// SEND invoice via Email (with PDF attachment)
router.post('/:id/send', protect, checkPermission('invoices', 'edit'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const client = await Client.findById(invoice.clientId);
        if (!client || !client.email) {
            return res.status(400).json({ message: 'Client email not found. Please update client details.' });
        }

        const Setting = require('../models/Setting');
        const settings = await Setting.findOne({ type: 'general' });
        const companyProfile = settings?.companyProfile || {};
        const currency = companyProfile.currency || 'INR';
        let locale = 'en-US';
        if (currency === 'INR') {
            locale = 'en-IN';
        } else if (currency === 'EUR') {
            locale = 'de-DE';
        } else if (currency === 'GBP') {
            locale = 'en-GB';
        } else if (currency === 'JPY') {
            locale = 'ja-JP';
        } else if (currency === 'CNY') {
            locale = 'zh-CN';
        } else if (currency === 'CAD') {
            locale = 'en-CA';
        } else if (currency === 'AUD') {
            locale = 'en-AU';
        } else if (currency === 'SGD') {
            locale = 'en-SG';
        } else if (currency === 'NZD') {
            locale = 'en-NZ';
        }
        const formatting = new Intl.NumberFormat(locale, { style: 'currency', currency: currency });

        const targetEmail = req.body.customEmail || client.email;
        if (process.env.NODE_ENV === 'development') {
            console.log(`[SEND] Starting send to ${targetEmail} for Invoice: ${invoice.invoiceNumber}`);
        }

        // Generate PDF attachment
        let pdfBuffer = null;
        try {
            const generateInvoicePDF = require('../utils/generateInvoicePDF');
            console.log(`[SEND] Calling generateInvoicePDF...`);
            pdfBuffer = await generateInvoicePDF(invoice, client, companyProfile, settings);
            console.log(`[SEND] PDF generated, size: ${pdfBuffer ? pdfBuffer.length : 'NULL'}`);
        } catch (pdfErr) {
            console.error('PDF generation failed:', pdfErr.message);
        }

        const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
        const invoicePageUrl = `${frontendBase}/invoices/${invoice._id}`;

        const message = `
            <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08);">
                <div style="background: #0047AB; padding: 32px 40px; text-align: center;">
                    <h1 style="color: white; margin: 0; font-size: 26px; font-weight: 800;">${companyProfile.name || 'NEXPRISM'}</h1>
                    <p style="color: rgba(255,255,255,0.7); margin: 6px 0 0; font-size: 13px;">Invoice #${invoice.invoiceNumber}</p>
                </div>
                <div style="padding: 36px 40px;">
                    <p style="color: #0f172a; font-size: 16px; margin: 0 0 16px;">Dear <strong>${client.name}</strong>,</p>
                    <p style="color: #475569; line-height: 1.6; margin: 0 0 28px;">Please find your invoice <strong>#${invoice.invoiceNumber}</strong> attached to this email as a PDF. You can also view and pay online using the button below.</p>
                    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 24px; margin-bottom: 28px;">
                        <table style="width: 100%; border-collapse: collapse;">
                            <tr>
                                <td style="padding: 6px 0; color: #64748b; font-size: 14px;">Invoice Date</td>
                                <td style="padding: 6px 0; text-align: right; color: #0f172a; font-weight: 600;">${new Date(invoice.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                            </tr>
                            <tr>
                                <td style="padding: 6px 0; color: #64748b; font-size: 14px;">Due Date</td>
                                <td style="padding: 6px 0; text-align: right; color: #dc2626; font-weight: 600;">${new Date(invoice.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                            </tr>
                            <tr><td colspan="2" style="border-top: 1px solid #e2e8f0; padding-top: 10px;"></td></tr>
                            <tr>
                                <td style="color: #0f172a; font-size: 18px; font-weight: 800;">Total Due</td>
                                <td style="text-align: right; color: #0047AB; font-size: 22px; font-weight: 800;">${formatting.format(invoice.total)}</td>
                            </tr>
                        </table>
                    </div>
                    <div style="text-align: center; margin-bottom: 24px;">
                        <a href="${invoicePageUrl}" style="display: inline-block; background: #0047AB; color: white; padding: 14px 36px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 16px;">View &amp; Pay Invoice &rarr;</a>
                    </div>
                    <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin-bottom: 24px; text-align: left; border: 1px solid #e2e8f0;">
                        <p style="color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase; margin: 0 0 8px;">Terms & Conditions</p>
                        <p style="color: #475569; font-size: 13px; margin: 0; line-height: 1.5; white-space: pre-wrap;">${invoice.termsAndConditions || settings?.billing?.termsAndConditions || 'Thank you for your business. Payment is expected within due date.'}</p>
                    </div>
                    <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">Or visit: <a href="${invoicePageUrl}" style="color: #0047AB;">${invoicePageUrl}</a></p>
                </div>
                <div style="background: #0f172a; padding: 20px 40px; text-align: center;">
                    <p style="color: #64748b; font-size: 12px; margin: 0;">Thank you for your business!</p>
                    ${companyProfile.email ? `<p style="color: #475569; font-size: 12px; margin: 6px 0 0;">${companyProfile.email}</p>` : ''}
                </div>
            </div>
        `;

        const emailOptions = {
            to: targetEmail,
            subject: `Invoice #${invoice.invoiceNumber} from ${companyProfile.name || 'Nexprism'} – ${formatting.format(invoice.total)}`,
            html: message,
            ...(pdfBuffer && {
                attachments: [{
                    filename: `Invoice-${invoice.invoiceNumber}.pdf`,
                    content: pdfBuffer,
                    contentType: 'application/pdf'
                }]
            })
        };

        console.log(`[SEND] Calling sendEmail...`);
        await sendEmail(emailOptions);
        console.log(`[SEND] sendEmail COMPLETED successfully.`);

        res.json({ success: true, message: `Invoice emailed to ${targetEmail}${pdfBuffer ? ' with PDF attachment' : ''}` });

    } catch (err) {
        console.error("Email send error:", err.message);
        res.status(500).json({
            message: "Email sending failed: " + err.message,
            errorDetail: err.code || 'UNKNOWN'
        });
    }
});


// Create Cashfree Payment Session (Allows public clients to pay their invoice)
router.post('/:id/payment-session', async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        if (invoice.status === 'paid') return res.status(400).json({ message: 'Invoice is already paid' });

        const client = await Client.findById(invoice.clientId);
        if (!client) return res.status(404).json({ message: 'Client not found' });

        // Fetch Settings for Cashfree credentials
        const Setting = require('../models/Setting');
        const settings = await Setting.findOne({ type: 'general' });
        const billing = settings?.billing || {};
        const companyProfile = settings?.companyProfile || {};

        const cashfreeClientId = billing.cashfreeClientId || process.env.CASHFREE_CLIENT_ID;
        const cashfreeClientSecret = billing.cashfreeClientSecret || process.env.CASHFREE_CLIENT_SECRET;
        const cashfreeMode = billing.cashfreeMode || process.env.CASHFREE_MODE || 'sandbox';

        if (!cashfreeClientId || !cashfreeClientSecret) {
            return res.status(400).json({ message: 'Cashfree credentials are not configured in settings.' });
        }

        const isSandbox = cashfreeMode !== 'production';
        const baseUrl = isSandbox
            ? 'https://sandbox.cashfree.com/pg'
            : 'https://api.cashfree.com/pg';

        const orderId = `INV_${invoice.invoiceNumber}_${Date.now()}`;
        const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');

        const orderData = {
            order_amount: invoice.total,
            order_currency: billing.currency || companyProfile.currency || 'INR',
            order_id: orderId,
            customer_details: {
                customer_id: client._id.toString(),
                customer_email: client.email,
                customer_phone: client.phone || '9999999999',
                customer_name: client.name
            },
            order_meta: {
                return_url: `${frontendBase}/invoices/${invoice._id}?status=success&order_id={order_id}`,
                notify_url: `${process.env.BACKEND_URL || 'http://localhost:5000'}/api/invoices/payment/webhook`
            }
        };

        const response = await axios.post(`${baseUrl}/orders`, orderData, {
            headers: {
                'x-client-id': cashfreeClientId,
                'x-client-secret': cashfreeClientSecret,
                'x-api-version': '2023-08-01',
                'Content-Type': 'application/json'
            }
        });

        invoice.cashfreeOrderId = response.data.order_id;
        invoice.cashfreePaymentSessionId = response.data.payment_session_id;
        await invoice.save();

        res.json({
            payment_session_id: response.data.payment_session_id,
            order_id: response.data.order_id,
            environment: isSandbox ? 'sandbox' : 'production'
        });

    } catch (err) {
        console.error("Cashfree Order Error:", err.response?.data || err.message);
        res.status(500).json({
            message: 'Failed to create payment session',
            error: err.response?.data || err.message
        });
    }
});

// Record MANUAL payment (Admin/Owner only) — full pay (unchanged behavior)
router.post('/:id/manual-payment', protect, checkPermission('invoices', 'mark_paid'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        invoice.status = 'paid';
        invoice.paidDate = new Date();
        invoice.amountPaid = invoice.total;
        invoice.payments = invoice.payments || [];
        invoice.payments.push({
            amount: invoice.total,
            method: 'manual-full',
            note: req.body?.note || 'Marked paid manually',
            paidAt: new Date(),
            recordedBy: req.user._id.toString()
        });
        await invoice.save();
        void syncInvoiceToGoogle(invoice, req.user, 'updated').catch(() => {});

        res.json({ success: true, message: 'Invoice marked as paid manually', invoice });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Additive partial payment (does not replace manual-payment)
router.post('/:id/payments', protect, checkPermission('invoices', 'mark_paid'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });
        if (invoice.status === 'paid') return res.status(400).json({ message: 'Invoice already paid' });
        if (invoice.status === 'cancelled') return res.status(400).json({ message: 'Invoice cancelled' });

        const amount = Number(req.body.amount || 0);
        if (!(amount > 0)) return res.status(400).json({ message: 'amount must be > 0' });

        invoice.payments = invoice.payments || [];
        invoice.payments.push({
            amount,
            method: req.body.method || 'manual',
            note: req.body.note || '',
            paidAt: req.body.paidAt ? new Date(req.body.paidAt) : new Date(),
            recordedBy: req.user._id.toString()
        });
        invoice.amountPaid = (invoice.amountPaid || 0) + amount;

        if (invoice.amountPaid >= invoice.total) {
            invoice.status = 'paid';
            invoice.paidDate = new Date();
            invoice.amountPaid = invoice.total;
        } else {
            invoice.status = 'partially-paid';
        }
        invoice.updatedAt = new Date();
        await invoice.save();
        void syncInvoiceToGoogle(invoice, req.user, 'updated').catch(() => {});
        res.json(invoice);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Verify Payment Status manually (Useful when Webhooks fail or for local dev)
router.get('/:id/verify-payment', protect, checkPermission('invoices', 'view'), async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id);
        if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
        const access = await assertInvoiceAccess(req, invoice);
        if (!access.ok) return res.status(access.status).json({ message: access.message });
        if (!invoice.cashfreeOrderId) return res.status(400).json({ message: 'No payment order found for this invoice' });

        // Fetch Settings for Cashfree credentials
        const Setting = require('../models/Setting');
        const settings = await Setting.findOne({ type: 'general' });
        const billing = settings?.billing || {};

        const cashfreeClientId = billing.cashfreeClientId || process.env.CASHFREE_CLIENT_ID;
        const cashfreeClientSecret = billing.cashfreeClientSecret || process.env.CASHFREE_CLIENT_SECRET;
        const cashfreeMode = billing.cashfreeMode || process.env.CASHFREE_MODE || 'sandbox';

        if (!cashfreeClientId || !cashfreeClientSecret) {
            return res.status(400).json({ message: 'Cashfree credentials are not configured.' });
        }

        const isSandbox = cashfreeMode !== 'production';
        const baseUrl = isSandbox
            ? 'https://sandbox.cashfree.com/pg'
            : 'https://api.cashfree.com/pg';

        const response = await axios.get(`${baseUrl}/orders/${invoice.cashfreeOrderId}`, {
            headers: {
                'x-client-id': cashfreeClientId,
                'x-client-secret': cashfreeClientSecret,
                'x-api-version': '2023-08-01'
            }
        });

        const orderStatus = response.data.order_status;

        if (orderStatus === 'PAID' || orderStatus === 'SUCCESS') {
            if (invoice.status !== 'paid') {
                invoice.status = 'paid';
                invoice.paidDate = new Date();
                await invoice.save();
                console.log(`[VERIFICATION] Invoice #${invoice.invoiceNumber} verified as PAID`);
            }
            return res.json({ status: 'paid', message: 'Payment verified and updated' });
        }

        res.json({ status: invoice.status, cashfreeStatus: orderStatus });

    } catch (err) {
        console.error("Verification Error:", err.response?.data || err.message);
        res.status(500).json({ message: 'Failed to verify payment', error: err.response?.data || err.message });
    }
});

// Cashfree Webhook - Public
router.post('/payment/webhook', async (req, res) => {
    try {
        // Log webhook for debugging (dev only)
        if (process.env.NODE_ENV === 'development') {
            console.log("Cashfree Webhook Received:", JSON.stringify(req.body));
        }

        // Verify webhook signature (REQUIRED for security)
        const signature = req.headers['x-webhook-signature'];
        const timestamp = req.headers['x-webhook-timestamp'];
        const Setting = require('../models/Setting');
        const settings = await Setting.findOne({ type: 'general' });
        const secret = settings?.billing?.cashfreeClientSecret || process.env.CASHFREE_CLIENT_SECRET;

        if (!secret) {
            console.warn('[SECURITY] Webhook rejected: Cashfree client secret is not configured in settings or env');
            return res.status(401).send('Webhook verification unconfigured');
        }
        if (!signature) {
            console.warn('[SECURITY] Webhook rejected: missing signature header');
            return res.status(401).send('Missing webhook signature');
        }
        const rawPayload = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
        const signedPayload = timestamp ? `${timestamp}${rawPayload}` : rawPayload;
        const expectedSignature = crypto.createHmac('sha256', secret).update(signedPayload).digest('base64');
        if (!timingSafeEqualStr(String(signature), expectedSignature)) {
            console.warn('[SECURITY] Invalid webhook signature rejected');
            return res.status(401).send('Invalid signature');
        }

        // Cashfree can send webhook in different formats depending on version/config
        const orderId = req.body.data?.order?.order_id || req.body.order_id;
        const paymentStatus = req.body.data?.payment?.payment_status || req.body.order_status;
        const paidAmount = Number(
            req.body.data?.payment?.payment_amount ??
            req.body.data?.order?.order_amount ??
            req.body.order_amount
        );

        if (paymentStatus === 'SUCCESS' || paymentStatus === 'PAID') {
            let targetInvoice = await Invoice.findOne({ cashfreeOrderId: orderId });

            if (!targetInvoice) {
                const parts = (orderId || '').split('_');
                if (parts.length >= 2) {
                    const invNo = parts[1];
                    targetInvoice = await Invoice.findOne({ invoiceNumber: invNo });
                }
            }

            if (targetInvoice && targetInvoice.status !== 'paid') {
                const remainingDue = Math.max(0, Number(targetInvoice.total || 0) - Number(targetInvoice.amountPaid || 0));
                if (!Number.isFinite(paidAmount) || paidAmount <= 0 || paidAmount < (remainingDue - 0.01)) {
                    console.warn(`[SECURITY] Cashfree payment amount mismatch for Invoice #${targetInvoice.invoiceNumber}: paid=${paidAmount}, expected>=${remainingDue}`);
                    return res.status(400).send('Payment amount verification failed');
                }
                targetInvoice.status = 'paid';
                targetInvoice.amountPaid = targetInvoice.total;
                targetInvoice.paidDate = new Date();
                await targetInvoice.save();
                console.log(`[PAYMENT] Invoice #${targetInvoice.invoiceNumber} paid via Cashfree Webhook`);
            }
        }

        res.status(200).send('OK');
    } catch (err) {
        console.error("Webhook Error:", err);
        res.status(500).send('Webhook Processing Failed');
    }
});

module.exports = router;

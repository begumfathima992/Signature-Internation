import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { sendBrevoEmail } from '../lib/brevo.js';
import { HttpError } from '../lib/http-error.js';
import { contactFormInput } from '../lib/schemas.js';

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// The email the company receives for one enquiry: an HTML version and a plain-text version.
export function buildEnquiryEmail(form, email) {
  const rows = [
    ['Name', form.name],
    ['Email', form.email],
    ['Phone', form.phone],
    ['Service', form.service],
    ...(form.topic ? [['Topic', form.topic]] : []),
  ];
  const htmlRows = rows
    .map(
      ([label, value]) =>
        `<tr><th align="left" style="padding:6px 16px 6px 0;color:#475569;font-weight:600;vertical-align:top">${label}</th>` +
        `<td style="padding:6px 0;color:#0f172a">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;font-size:15px">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;color:#1e3a5f">New enquiry from the website</h1>
<table cellspacing="0" cellpadding="0" style="border-collapse:collapse">${htmlRows}</table>
<h2 style="margin:24px 0 8px;font-size:16px;color:#1e3a5f">Message</h2>
<p style="margin:0;white-space:pre-wrap;color:#0f172a;line-height:1.5">${escapeHtml(form.message)}</p>
<p style="margin:24px 0 0;font-size:13px;color:#64748b">Reply to this email to answer ${escapeHtml(form.name)} directly. They agreed to be contacted.</p>
</div></body></html>`;
  const text = [
    'New enquiry from the website',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    form.message,
    '',
    `Reply to this email to answer ${form.name} directly. They agreed to be contacted.`,
  ].join('\n');

  return {
    sender: { name: email.fromName, email: email.fromEmail },
    to: [{ email: email.to }],
    replyTo: { name: form.name, email: form.email },
    subject: `Website enquiry: ${form.service} – ${form.name}`.replace(/[\r\n]+/g, ' '),
    htmlContent: html,
    textContent: text,
  };
}

// POST /api/contact: the website's contact form. Validates, then emails the enquiry to CONTACT_TO_EMAIL.
export function contactFormRouter(config) {
  const router = Router();

  // 5 messages per hour per visitor (req.ip relies on 'trust proxy', set in app.js).
  const limiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'You have sent several messages already. Please wait an hour or email us directly.' },
  });

  router.post('/', limiter, async (req, res) => {
    const form = contactFormInput.parse(req.body ?? {});
    // A bot filled the hidden field: answer as if it worked, send nothing.
    if (form.website) return res.json({ ok: true });

    const message = buildEnquiryEmail(form, config.email);
    if (!config.email.brevoApiKey) {
      if (config.isProduction) {
        console.error('[contact] BREVO_API_KEY is not set, so the enquiry could not be emailed.');
        throw new HttpError(503, `Our message service is not available. Please email us at ${config.email.to}.`);
      }
      console.log(`[contact] Dry run (no BREVO_API_KEY): would email ${message.to[0].email}: ${message.subject}`);
      return res.json({ ok: true, dryRun: true });
    }

    try {
      await sendBrevoEmail({ apiKey: config.email.brevoApiKey, message, fetchImpl: config.fetch });
    } catch (error) {
      console.error('[contact] Sending through Brevo failed:', error.message);
      throw new HttpError(
        502,
        `We could not send your message just now. Please try again or email us at ${config.email.to}.`,
      );
    }
    res.json({ ok: true });
  });

  return router;
}

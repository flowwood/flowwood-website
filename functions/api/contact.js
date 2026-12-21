import site from '../../content/site.json' with { type: 'json' };
import { esc } from '../../src/js/bem.js';
import { createI18n } from '../../src/js/i18n.js';
import { ODOO_LANG } from '../../src/js/odoo.js';
import { guard } from '../_lib/guard.js';
import { connect, emailShop, htmlOf } from '../_lib/odoo-order.js';

const LIMITS = site.limits;
const FIELDS = ['name', 'email', 'phone', 'message'];
const LOCAL_PAGE = /^(?:\/[a-z0-9-]+)+\/$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REFUSED = { challenge: { outcome: 'unverified', status: 403 } };

const localeOf = (page) => (Object.hasOwn(site.locales, page.split('/')[1]) ? page.split('/')[1] : site.defaultLocale);
const singleLine = (text) => text.replace(/[\r\n]+/g, ' ');

function readSubmission(form) {
  const field = (name) => String(form.get(name) ?? '').trim();
  const back = field('back');
  const page = LOCAL_PAGE.test(back) ? back : '/';
  return {
    name: singleLine(field('name')),
    email: field('email'),
    phone: singleLine(field('phone')),
    message: field('message').replace(/\r\n?/g, '\n'),
    honeypot: field('website'),
    token: field('cf-turnstile-response'),
    page,
    locale: localeOf(page),
  };
}

const withinLimits = (submission) => FIELDS.every((name) => submission[name].length <= LIMITS[name]);
const isComplete = (submission) => Boolean(submission.name && EMAIL.test(submission.email) && submission.message && withinLimits(submission));

const subjectOf = (submission) => `Contact: ${submission.name}`;

const labelled = (label, html) => `<p><strong>${esc(label)}:</strong> ${html}</p>`;
const link = (scheme, target, value) => `<a href="${scheme}:${esc(target)}">${esc(value)}</a>`;

function detailsHtml({ name, email, phone, message }) {
  const { t } = createI18n(site, site.defaultLocale);
  return [
    labelled(t('field.name'), esc(name)),
    labelled(t('field.email'), link('mailto', email, email)),
    labelled(t('field.phone'), phone ? link('tel', phone.replace(/[^+\d]/g, ''), phone) : '–'),
    labelled(t('contact.message'), ''),
    htmlOf(message),
  ].join('');
}

async function saveLead(odoo, submission) {
  const [language] = await odoo.searchRead('res.lang', [['code', '=', ODOO_LANG[submission.locale]]], ['id']);
  return odoo.create('crm.lead', {
    name: subjectOf(submission),
    contact_name: submission.name,
    email_from: submission.email,
    phone: submission.phone,
    lang_id: language?.id ?? false,
    description: detailsHtml(submission),
  });
}

async function deliver(env, submission) {
  const odoo = connect(env);
  await saveLead(odoo, submission);
  const email = { replyTo: submission.email, subject: subjectOf(submission), html: detailsHtml(submission) };
  await emailShop(odoo, env, email).catch((error) => console.error(error));
  return true;
}

function reportFailure(error) {
  console.error(error);
  return false;
}

const wantsJson = (request) => (request.headers.get('Accept') || '').includes('application/json');

const backTo = (request, submission, outcome) => Response.redirect(new URL(`${submission.page}#contact__status--${outcome}`, request.url).href, 303);

const answer = (request, submission, outcome, status) => (wantsJson(request) ? Response.json({ outcome }, { status }) : backTo(request, submission, outcome));

export async function onRequestPost(context) {
  const { request, env } = context;
  const submission = readSubmission(await request.formData().catch(() => new FormData()));
  const refused = await guard(context, submission.token);
  if (refused === 'origin') return new Response(null, { status: 403 });
  if (refused) return answer(request, submission, REFUSED[refused].outcome, REFUSED[refused].status);
  if (submission.honeypot) return answer(request, submission, 'sent', 200);
  const delivered = isComplete(submission) && (await deliver(env, submission).catch(reportFailure));
  return delivered ? answer(request, submission, 'sent', 200) : answer(request, submission, 'failed', 502);
}

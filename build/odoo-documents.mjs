import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ODOO_LANG, PAID_STATES } from '../src/js/odoo.js';
import { createI18n } from '../src/js/i18n.js';
import { esc } from '../src/js/bem.js';

export const MAIL_LAYOUT = 'flowwood.mail_layout';
export const REPORT_LAYOUT = 'flowwood.external_layout';
const FONTS = 'https://fonts.googleapis.com/css2?family=Jost:wght@300;400&amp;family=IBM+Plex+Sans:wght@400;500&amp;display=swap';
const REPORT_FONTS = 'https://fonts.googleapis.com/css2?family=Jost:wght@300;400&family=IBM+Plex+Sans&display=swap';

const PAID = `(${PAID_STATES.map((state) => `'${state}'`).join(', ')})`;

export async function tokensOf(root) {
  const css = await readFile(join(root, 'src/css/base.css'), 'utf8');
  const tokens = new Map([...css.matchAll(/--([cf]-[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  return (name) => {
    if (!tokens.has(name)) throw new Error(`base.css has no token --${name}`);
    return tokens.get(name);
  };
}

function stringsOf(site, catalog) {
  const [from, to] = catalog.delivery.weeks;
  const vars = { from, to };
  return Object.fromEntries(Object.entries(ODOO_LANG).map(([locale, lang]) => {
    const i18n = createI18n(site, locale);
    const texts = Object.fromEntries(Object.keys(site.ui.invoiceEmail).map((key) => [key, i18n.t(`invoiceEmail.${key}`, vars)]));
    const links = {
      terms: i18n.t('footer.terms'),
      privacy: i18n.t('footer.privacy'),
      termsUrl: site.origin + i18n.url('terms'),
      privacyUrl: site.origin + i18n.url('privacy'),
      home: site.origin + i18n.url('home'),
    };
    return [lang, { ...texts, ...links }];
  }));
}

const literal = (value) => esc(JSON.stringify(value));
const chooser = (strings, fallback) => (langExpression) =>
  `<t t-set="fw_all" t-value="${literal(strings)}"/><t t-set="fw" t-value="fw_all.get(${langExpression}) or fw_all['${fallback}']"/>`;

function emailStyles(k) {
  const body = `font-family:${k('f-body')};`.replaceAll('"', "'");
  const display = `font-family:${k('f-display')};`.replaceAll('"', "'");
  return {
    eyebrow: `${body}font-size:11px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${k('c-subtle')};`,
    text: `${body}font-size:16px;line-height:1.6;color:${k('c-ink-soft')};`,
    small: `${body}font-size:13px;line-height:1.5;color:${k('c-muted')};`,
    value: `${body}font-size:15px;line-height:1.4;color:${k('c-ink')};`,
    title: `${display}font-weight:300;font-size:32px;line-height:1.15;letter-spacing:-0.01em;color:${k('c-ink')};`,
    item: `${display}font-weight:400;font-size:18px;line-height:1.3;color:${k('c-ink')};`,
    figure: `${display}font-weight:300;font-size:18px;white-space:nowrap;color:${k('c-ink')};`,
    total: `${display}font-weight:300;font-size:28px;white-space:nowrap;color:${k('c-ink')};`,
    button: `${body}font-size:12px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:${k('c-paper')};text-decoration:none;display:inline-block;padding:18px 28px;`,
    link: `color:${k('c-ink')};text-decoration:underline;`,
  };
}

function mailLayout(site, choose, k) {
  const s = emailStyles(k);
  return `<t t-name="${MAIL_LAYOUT}">
<t t-set="fw_lang" t-value="record.partner_id.lang if record and 'partner_id' in record else lang"/>
${choose('fw_lang')}
<t t-set="fw_partner" t-value="company.partner_id"/>
<html t-att-lang="(fw_lang or 'nl_NL').split('_')[0]">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="color-scheme" content="light"/>
<meta name="supported-color-schemes" content="light"/>
<link rel="stylesheet" href="${FONTS}"/>
<style>@media (max-width: 620px) { .fw-pad { padding-left: 24px !important; padding-right: 24px !important; } .fw-title { font-size: 28px !important; } }</style>
</head>
<body style="margin:0;padding:0;background-color:${k('c-panel')};">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${k('c-panel')}" style="background-color:${k('c-panel')};">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;">
<tr><td class="fw-pad" bgcolor="${k('c-sidebar')}" style="background-color:${k('c-sidebar')};padding:22px 48px;">
<a t-att-href="fw['home']" style="font-family:${k('f-display').replaceAll('"', "'")};font-size:24px;letter-spacing:-0.02em;color:${k('c-paper')};text-decoration:none;">${esc(site.name)}</a>
</td></tr>
<tr><td class="fw-pad" bgcolor="${k('c-surface')}" style="background-color:${k('c-surface')};padding:44px 48px 48px;">
<t t-out="message.body"/>
</td></tr>
<tr><td class="fw-pad" style="padding:28px 48px 8px;${s.small}">
<p style="margin:0 0 10px;${s.small}"><t t-out="company.name"/> · <t t-out="fw_partner.street"/>, <t t-out="fw_partner.zip"/> <t t-out="fw_partner.city"/> · <t t-out="fw['vatNumber']"/> <t t-out="company.vat"/></p>
<p style="margin:0 0 10px;${s.small}"><a t-att-href="fw['termsUrl']" style="color:${k('c-muted')};" t-out="fw['terms']"/> · <a t-att-href="fw['privacyUrl']" style="color:${k('c-muted')};" t-out="fw['privacy']"/> · <a t-att-href="fw['home']" style="color:${k('c-muted')};">${esc(new URL(site.origin).host)}</a></p>
<p style="margin:0;${s.small}" t-out="fw['why']"/>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
</t>`;
}

function summaryRow(s, label, value, k) {
  const cell = `padding:10px 0;border-bottom:1px solid ${k('c-line')};`;
  return `<tr><td style="${cell}${s.eyebrow}">${label}</td><td align="right" style="${cell}${s.value}">${value}</td></tr>`;
}

function emailBody(site, choose, k) {
  const s = emailStyles(k);
  return `<div>
${choose('object.partner_id.lang')}
<t t-set="paid" t-value="object.payment_state in ${PAID}"/>
<t t-set="posted" t-value="object.state == 'posted'"/>
<t t-set="total" t-value="format_amount(object.amount_total, object.currency_id)"/>
<t t-set="lines" t-value="object.invoice_line_ids.filtered(lambda line: line.display_type == 'product')"/>
<t t-set="long_date" t-value="lambda day: format_date(day, date_format='d MMMM y')"/>
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${k('c-surface')};" t-out="(fw['preheaderPaid'] if paid else fw['preheaderDue']).replace('{amount}', total)"/>
<p style="margin:0 0 10px;${s.text}" t-out="fw['greeting'].replace('{name}', (object.partner_id.name or '').split(' ')[0])"/>
<h1 class="fw-title" style="margin:0 0 16px;${s.title}" t-out="fw['titlePaid'] if paid else fw['titleDue']"/>
<p style="margin:0 0 32px;${s.text}" t-out="fw['introPaid'] if paid else fw['introDue']"/>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 36px;border-top:1px solid ${k('c-ink')};">
${summaryRow(s, `<t t-out="fw['invoice']"/>`, `<t t-out="object.name if posted else fw['draft']"/>`, k)}
<t t-if="object.invoice_date">${summaryRow(s, `<t t-out="fw['date']"/>`, `<t t-out="long_date(object.invoice_date)"/>`, k)}</t>
<t t-if="object.ref">${summaryRow(s, `<t t-out="fw['order']"/>`, `<t t-out="object.ref"/>`, k)}</t>
${summaryRow(s, `<t t-out="fw['status']"/>`, `<span t-if="paid" style="color:${k('c-brand')};font-weight:500;" t-out="fw['paid']"/><t t-elif="object.invoice_date_due" t-out="fw['due'].replace('{date}', long_date(object.invoice_date_due))"/><t t-else="" t-out="fw['draft']"/>`, k)}
</table>
<p style="margin:0 0 4px;${s.eyebrow}" t-out="fw['items']"/>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 32px;">
<tr t-foreach="lines" t-as="line">
<t t-set="label" t-value="(line.label or line.name or '').split('\\n')"/>
<td valign="top" style="padding:16px 16px 16px 0;border-bottom:1px solid ${k('c-line')};">
<div style="${s.item}" t-out="label[0]"/>
<div t-foreach="label[1:]" t-as="detail" style="${s.small}" t-out="detail"/>
<div t-if="line.quantity != 1" style="${s.small}" t-out="fw['quantity'].replace('{n}', '%g' % line.quantity)"/>
</td>
<td valign="top" align="right" style="padding:16px 0;border-bottom:1px solid ${k('c-line')};${s.figure}" t-out="format_amount(line.price_total, object.currency_id)"/>
</tr>
<tr>
<td style="padding:20px 16px 0 0;${s.eyebrow}" t-out="fw['total']"/>
<td align="right" style="padding:14px 0 0;${s.total}" t-out="total"/>
</tr>
<tr>
<td style="padding:4px 16px 0 0;${s.small}" t-out="fw['vat']"/>
<td align="right" style="padding:4px 0 0;${s.small}" t-out="format_amount(object.amount_tax, object.currency_id)"/>
</tr>
</table>
<t t-if="paid and object.invoice_origin">
<p style="margin:0 0 6px;${s.eyebrow}" t-out="fw['nextTitle']"/>
<p style="margin:0 0 36px;${s.text}" t-out="fw['nextBody']"/>
</t>
<table t-if="posted" role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 36px;">
<tr><td bgcolor="${k('c-ink')}" style="background-color:${k('c-ink')};">
<a t-att-href="object.get_base_url() + object.get_portal_url(report_type='pdf', download=True)" style="${s.button}"><t t-out="fw['download']"/> →</a>
</td></tr>
</table>
<p style="margin:0;${s.text}"><t t-out="fw['help'].split('{phone}')[0]"/><a href="tel:${esc(site.contact.phone.replace(/[^+\d]/g, ''))}" style="${s.link}white-space:nowrap;">${esc(site.contact.phone)}</a><t t-out="fw['help'].split('{phone}')[1]"/></p>
</div>`;
}

function reportCss(k) {
  const body = k('f-body').replaceAll('"', "'");
  const display = k('f-display').replaceAll('"', "'");
  return {
    shared: `@import url('${REPORT_FONTS}');
.fw { font-family: ${body}; color: ${k('c-ink')}; font-size: 10pt; }
.fw-row { overflow: hidden; }
.fw-start { float: left; }
.fw-end { float: right; text-align: right; }`,
    header: `.fw-wordmark { font-family: ${display}; font-size: 26pt; letter-spacing: -0.02em; line-height: 1; color: ${k('c-ink')}; }
.fw-seller { text-align: right; font-size: 8.5pt; line-height: 1.5; color: ${k('c-muted')}; }
.fw-seller strong { color: ${k('c-ink')}; font-weight: 400; }
.fw-rule { border-bottom: 1px solid ${k('c-ink')}; margin-top: 14px; }`,
    article: `.fw.article address, .fw.article [name=address] { font-size: 10pt; line-height: 1.5; }
.fw.article h2 { font-family: ${display}; font-weight: 300; font-size: 26pt; letter-spacing: -0.01em; color: ${k('c-ink')} !important; margin: 8px 0 18px; }
.fw.article #informations { margin-bottom: 24px !important; }
.fw.article #informations strong { display: block; font-size: 7pt; font-weight: 400; letter-spacing: 0.14em; text-transform: uppercase; color: ${k('c-subtle')} !important; margin-bottom: 3px; }
.fw.article #informations .fw-paid { color: ${k('c-brand')}; }
.fw.article, .fw.article td, .fw.article span, .fw.article address, .fw.article div { font-weight: 400; }
.fw.article table.o_main_table thead th { font-size: 7pt; font-weight: 400; letter-spacing: 0.14em; text-transform: uppercase; color: ${k('c-subtle')}; border-bottom: 1px solid ${k('c-ink')} !important; padding: 6px 0 6px 12px; }
.fw.article table.o_main_table thead th:first-child { padding-left: 0; }
.fw.article table.o_main_table tbody td { border-bottom: 1px solid ${k('c-line')}; padding: 10px 0 10px 12px; vertical-align: top; }
.fw.article table.o_main_table tbody td:first-child { padding-left: 0; }
.fw.article table.o_main_table [name=account_invoice_line_name] span { font-size: 10.5pt; }
.fw.article .o_total_table td { padding: 5px 0 5px 24px; font-size: 9.5pt; color: ${k('c-muted')}; border: 0 !important; }
.fw.article .o_total_table tr.o_total td { padding-top: 10px; border-top: 1px solid ${k('c-ink')} !important; color: ${k('c-ink')}; }
.fw.article .o_total_table tr.o_total td, .fw.article .o_total_table tr.o_total strong { font-family: ${display}; font-weight: 300; font-size: 16pt; color: ${k('c-ink')} !important; }
.fw.article .o_total_table .oe_payment_label { font-style: normal; color: ${k('c-brand')}; }
.fw.article #qrcode { display: none !important; }`,
    footer: `.fw-footer .fw-rule { border-top: 1px solid ${k('c-line')}; }
.fw-footer .fw-row { padding-top: 8px; font-size: 7.5pt; line-height: 1.5; color: ${k('c-subtle')}; vertical-align: top; }
.fw-footer .fw-start { width: 85%; }
.fw-footer .fw-end { white-space: nowrap; }`,
  };
}

function reportLayout(site, choose, k) {
  const css = reportCss(k);
  return `<t t-name="${REPORT_LAYOUT}">
${choose('lang')}
<t t-set="fw_partner" t-value="company.partner_id"/>
<div t-attf-class="header o_company_#{company.id}_layout fw fw-header">
<style>${css.shared}\n${css.header}</style>
<div class="fw-row">
<div class="fw-start fw-wordmark">${esc(site.name)}</div>
<div class="fw-end fw-seller"><strong t-out="company.name"/><br/><t t-out="fw_partner.street"/><br/><t t-out="fw_partner.zip"/> <t t-out="fw_partner.city"/>, <t t-out="fw_partner.country_id.name"/><br/><t t-out="fw['vatNumber']"/> <t t-out="forced_vat or company.vat"/></div>
</div>
<div class="fw-rule"/>
</div>
<div t-attf-class="o_company_#{company.id}_layout article fw" t-att-data-oe-model="o and o._name" t-att-data-oe-id="o and o.id" t-att-data-oe-lang="o and o.env.context.get('lang')">
<style>${css.shared}\n${css.article}</style>
<t t-call="web.address_layout"/>
<h3 t-if="report_type == 'pdf'" t-out="layout_document_title or ' '" class="opacity-0 mb-0 h-0"/>
<h2 t-out="layout_document_title"/>
<t t-out="0"/>
</div>
<div t-attf-class="footer o_company_#{company.id}_layout fw fw-footer">
<style>${css.shared}\n${css.footer}</style>
<div class="fw-rule"/>
<div class="fw-row">
<div class="fw-start"><t t-out="company.name"/> · <t t-out="fw_partner.street"/>, <t t-out="fw_partner.zip"/> <t t-out="fw_partner.city"/> · <t t-out="fw['vatNumber']"/> <t t-out="forced_vat or company.vat"/><br/>${esc(site.contact.email)} · ${esc(site.contact.phone)} · ${esc(new URL(site.origin).host)}</div>
<div class="fw-end"><t t-if="report_type == 'pdf'"><t t-out="fw['page']"/> <span class="page"/> / <span class="topage"/></t></div>
</div>
</div>
</t>`;
}

function invoiceStatus(choose) {
  return `<data>
<xpath expr="//div[@id='informations']" position="inside">
<div class="col" name="fw_status" t-if="o.payment_state in ${PAID}">
${choose('lang')}
<strong t-out="fw['status']"/>
<div class="fw-paid" t-out="fw['paid']"/>
</div>
</xpath>
<xpath expr="//p[@name='payment_communication']/.." position="attributes">
<attribute name="t-if">o.move_type in ('out_invoice', 'in_refund') and o.payment_reference and o.payment_state not in ${PAID}</attribute>
</xpath>
</data>`;
}

export async function documentsOf(root, site, catalog) {
  const tokens = await tokensOf(root);
  const strings = stringsOf(site, catalog);
  const fallback = ODOO_LANG[site.defaultLocale];
  const choose = chooser(strings, fallback);
  const subjects = Object.fromEntries(Object.entries(strings).map(([lang, s]) => [lang, s.subject]));
  return {
    mailLayout: mailLayout(site, choose, tokens),
    reportLayout: reportLayout(site, choose, tokens),
    invoiceStatus: invoiceStatus(choose),
    body: emailBody(site, choose, tokens),
    subject: `{{ (${JSON.stringify(subjects)}.get(object.partner_id.lang) or ${JSON.stringify(subjects[fallback])}) + ((' ' + object.name) if object.state == 'posted' else '') }}`,
    from: `${site.name} <{{ object.company_id.default_from_email }}>`,
    replyTo: site.contact.email,
  };
}

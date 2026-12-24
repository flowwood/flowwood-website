import { FwElement, page } from '../../js/element.js';
import { cart, details, stock } from '../../js/store.js';
import { sum } from '../../js/catalog.js';
import { SELLER_COUNTRY, VAT_RATE, isIntraCommunity, parseVat, withoutVat } from '../../js/vat.js';
import { checkoutErrors, checkoutLines } from './checkout.template.js';
import '../address/address.js';

const REMEMBERED = [
  ...['business', 'vat', 'company'],
  ...['email', 'phone', 'name', 'country', 'address', 'address2', 'postcode', 'city', 'same-billing'],
  ...['billing-name', 'billing-country', 'billing-address', 'billing-postcode', 'billing-city'],
];
const DAY_MS = 86_400_000;

const LOOKUP_TEXTS = { checking: 'lookupChecking', valid: 'lookupValid', invalid: 'lookupInvalid', unavailable: 'lookupUnavailable' };

const isValue = (el) => el.type !== 'checkbox';
const errorText = (input) => document.getElementById(input.dataset.error)?.textContent || input.validationMessage;
const valuesOf = (controls) => Object.fromEntries(controls.map((el) => [el.name, isValue(el) ? el.value.trim() : el.checked]));

customElements.define(
  'fw-checkout',
  class extends FwElement {
    async setup() {
      this.form = this.$('.checkout__form');
      this.pageTitle = document.title;
      this.validates();
      this.restore();
      this.vatChanged();
      this.syncBusiness();
      this.on('change', '[name="same-billing"]', () => this.syncBilling());
      this.on('change', '[name="business"]', () => this.syncBusiness());
      this.on('input', '[name="vat"]', () => this.vatChanged());
      this.on('focusout', '[name="vat"]', () => this.tidyVat());
      this.on('change', '[data-country]', () => this.render());
      this.on('click', '.checkout__forget', () => this.forget());
      this.on('click', '.checkout__error-link', (e, a) => {
        e.preventDefault();
        document.getElementById(a.hash.slice(1))?.focus();
      });
      this.on('submit', '.checkout__form', (e) => {
        e.preventDefault();
        this.submit();
      });
      addEventListener('pageshow', () => (this.$('.checkout__submit').disabled = false), { signal: this.signal });
      this.ctx = await page();
      if (this.signal.aborted) return;
      this.soldOut = new Set();
      this.on('click', '.checkout__sold-out-remove', () => this.clearSoldOut());
      addEventListener('cart:change', () => this.render(), { signal: this.signal });
      addEventListener('stock:change', () => this.stockLoaded(), { signal: this.signal });
      this.stockLoaded();
      stock.refresh();
      this.checkCompany({ fill: false });
    }

    get business() {
      return this.form.elements.business.checked;
    }

    get vat() {
      return this.business ? parseVat(this.form.elements.vat.value) : null;
    }

    get intraCommunity() {
      return Boolean(this.vat) && isIntraCommunity(this.vat, this.form.elements.country.value);
    }

    get registered() {
      return this.vat && this.lookup?.vat === this.vat.full ? this.lookup : null;
    }

    get vatExempt() {
      return this.intraCommunity && this.registered?.status === 'valid';
    }

    syncBusiness() {
      const { business } = this;
      const billingName = this.form.elements['billing-name'];
      this.$('#checkout__section--company').disabled = !business;
      billingName.disabled = business;
      billingName.closest('.field').hidden = business;
      for (const el of this.$$('[data-business]')) el.hidden = !business;
      this.checkCompany();
    }

    vatChanged() {
      const input = this.form.elements.vat;
      input.setCustomValidity(!input.value || parseVat(input.value) ? '' : errorText(input));
      this.checkCompany();
    }

    tidyVat() {
      if (this.vat) this.form.elements.vat.value = this.vat.full;
      this.checkCompany();
    }

    async checkCompany({ fill = true } = {}) {
      if (this.ctx && this.vat && (this.registered?.status ?? 'unavailable') === 'unavailable') await this.register(this.vat.full, fill);
      this.render();
    }

    async register(vat, fill) {
      const answer = this.askRegister(vat);
      const lookup = (this.lookup = { vat, status: 'checking', answer });
      this.render();
      const { status, name, address } = await answer;
      if (this.lookup !== lookup) return;
      Object.assign(lookup, { status, name });
      if (fill) this.fillCompany({ name, address });
      this.filled = { name, address };
    }

    askRegister(vat) {
      return this.post('vat', { vat })
        .then((answer) => (answer.status in LOOKUP_TEXTS ? answer : Promise.reject(new Error(answer.error))))
        .catch(() => ({ status: 'unavailable' }));
    }

    fillCompany({ name, address }) {
      const { company } = this.form.elements;
      if (name && ['', this.filled?.name].includes(company.value.trim())) company.value = name;
      if (!address) return;
      const [shipping, billing] = this.$$('fw-address');
      const untouched = (part) => part.empty || (this.filled?.address && part.isAt(this.filled.address));
      if (!untouched(billing)) return;
      billing.fillConfirmed(address);
      if (untouched(shipping)) return shipping.fillConfirmed(address);
      if (shipping.isAt(address)) return;
      this.form.elements['same-billing'].checked = false;
      this.syncBilling();
    }

    stockLoaded() {
      for (const p of this.ctx.catalog.data.products) if (stock.of(p) === 0) this.soldOut.add(p.id);
      this.render();
    }

    soldOutLines() {
      return this.ctx.catalog.groups(cart.lines).filter((g) => this.soldOut.has(g.product.id)).flatMap((g) => g.lines);
    }

    showSoldOut() {
      const { i18n, catalog } = this.ctx;
      const names = [...new Set(this.soldOutLines().map((l) => catalog.product(l.config.product).name))];
      const notice = this.$('.checkout__sold-out');
      notice.hidden = names.length === 0;
      if (notice.hidden) return false;
      this.$('.checkout__sold-out-text').textContent = names.length === 1 ? i18n.t('checkout.soldOut', { name: names[0] }) : i18n.t('checkout.soldOutSeveral', { names: names.join(', ') });
      return true;
    }

    clearSoldOut() {
      cart.remove(...this.soldOutLines().map((l) => l.key));
      this.$('.checkout__status').hidden = true;
      this.$('.checkout__submit').focus();
    }

    get controls() {
      return [...this.form.elements].filter((el) => el.name);
    }

    restore() {
      const saved = details.get();
      if (!saved) return;
      for (const el of this.controls) {
        if (!(el.name in saved)) continue;
        if (isValue(el)) el.value = saved[el.name];
        else el.checked = saved[el.name];
      }
      this.form.elements.remember.checked = true;
      for (const more of this.$$('.checkout__more')) more.open ||= [...more.querySelectorAll('.field__input')].some((el) => el.value);
      for (const select of this.$$('[data-country]')) select.dispatchEvent(new Event('change', { bubbles: true }));
      this.syncBilling();
      this.$('.checkout__saved').hidden = false;
    }

    forget() {
      details.forget();
      this.form.elements.remember.checked = false;
      this.$('.checkout__saved-text').textContent = this.ctx?.i18n.t('checkout.forgotten') ?? '';
      this.$('.checkout__forget').remove();
    }

    syncBilling() {
      this.$('.checkout__billing').disabled = this.form.elements['same-billing'].checked;
    }

    get overview() {
      return JSON.stringify([valuesOf(this.controls), this.$('.checkout__submit-total').textContent]);
    }

    async submit() {
      const submit = this.$('.checkout__submit');
      const { overview } = this;
      submit.disabled = true;
      await this.registered?.answer;
      if (this.overview !== overview) {
        submit.disabled = false;
        return this.showStatus(this.ctx.i18n.t('checkout.lookupFilled'));
      }
      const addresses = this.$$('fw-address').filter((a) => a.enabled);
      await Promise.all(addresses.map((a) => a.check()));
      submit.disabled = false;
      const invalid = this.controls.filter((el) => el.willValidate && !el.checkValidity());
      this.showErrors(invalid);
      if (invalid.length) return;
      const remembered = this.controls.filter((el) => !el.matches(':disabled') && REMEMBERED.includes(el.name));
      if (this.form.elements.remember.checked) details.save(valuesOf(remembered));
      else details.forget();
      await this.placeOrder();
    }

    async placeOrder() {
      if (this.showSoldOut()) return this.$('.checkout__sold-out').focus();
      const submit = this.$('.checkout__submit');
      submit.disabled = true;
      submit.ariaBusy = 'true';
      const result = await this.postOrder().catch(() => null);
      if (result?.checkout) return location.assign(result.checkout);
      submit.disabled = false;
      submit.ariaBusy = 'false';
      if (result?.error === 'stock') return this.stockChanged(result.products);
      if (result?.error === 'vat') this.vatRefused();
      this.showStatus(this.failureText(result));
    }

    stockChanged(products) {
      for (const { product, left } of products) if (!left) this.soldOut.add(product);
      this.render();
      const short = products.filter(({ left }) => left);
      if (short.length) this.showStatus(this.failureText({ error: 'stock', products: short }));
      else this.$('.checkout__status').hidden = true;
      if (this.showSoldOut()) this.$('.checkout__sold-out').focus();
    }

    vatRefused() {
      this.lookup = { ...this.lookup, status: 'unavailable' };
      this.render();
    }

    async post(path, body) {
      const response = await fetch(new URL(`../../api/${path}`, import.meta.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      return response.json();
    }

    postOrder() {
      const lines = this.ctx.catalog.groups(cart.lines).flatMap((g) => g.lines).filter((l) => l.qty > 0).map((l) => [l.key, l.qty]);
      const values = valuesOf(this.controls.filter((el) => !el.matches(':disabled') && el.name !== 'remember'));
      return this.post('order', { locale: this.ctx.locale, lines: Object.fromEntries(lines), details: values, vatExempt: this.vatExempt });
    }

    failureText(result) {
      const { i18n, catalog } = this.ctx;
      if (result?.error === 'vat') return i18n.t('checkout.vatRefused', { rate: VAT_RATE });
      if (result?.error !== 'stock') return i18n.t('checkout.orderFailed');
      return result.products.map(({ product, left }) => i18n.t(left ? 'checkout.stockLeft' : 'checkout.soldOut', { name: catalog.product(product)?.name ?? product, left })).join(' ');
    }

    showStatus(text) {
      const status = this.$('.checkout__status');
      this.$('.checkout__status-text').textContent = text;
      status.hidden = false;
      status.focus();
    }

    showErrors(invalid) {
      const box = this.$('.checkout__errors');
      box.hidden = invalid.length === 0;
      document.title = invalid.length && this.ctx ? this.ctx.i18n.t('checkout.errorTitle', { title: this.pageTitle }) : this.pageTitle;
      if (!invalid.length) return;
      this.$('.checkout__error-list').innerHTML = checkoutErrors(invalid.map((input) => ({ key: input.name, href: `#${input.id}`, text: errorText(input) })));
      this.$('.checkout__status').hidden = true;
      box.focus();
    }

    render() {
      if (!this.ctx) return;
      const { i18n, catalog } = this.ctx;
      const { business, vatExempt } = this;
      const shown = business ? withoutVat : (amount) => amount;
      const groups = catalog.groups(cart.lines);
      const all = groups.flatMap((g) => g.lines).filter((l) => l.qty > 0);
      const lines = all.filter((l) => !this.soldOut.has(l.config.product));
      this.showWhen(all.length === 0 ? 'empty' : 'filled');
      const delivery = catalog.data.delivery.price;
      const gross = sum(lines, (l) => l.price * l.qty) + delivery;
      const total = vatExempt ? withoutVat(gross) : gross;
      this.$('.checkout__lines').innerHTML = checkoutLines(this.ctx, groups, { soldOut: this.soldOut, business, shown });
      if (!this.$('.checkout__sold-out').hidden) this.showSoldOut();
      this.$('[data-subtotal]').textContent = i18n.money(shown(gross) - shown(delivery));
      this.$$('[data-delivery]').forEach((el) => (el.textContent = delivery ? i18n.money(shown(delivery)) : i18n.t('checkout.free')));
      this.$('[data-tax]').textContent = i18n.money(total - shown(gross));
      this.$('[data-vat]').textContent = i18n.t(vatExempt ? 'checkout.vatExempt' : 'checkout.vat');
      this.$$('[data-total]').forEach((el) => (el.textContent = i18n.money(total)));
      this.$('[data-count]').textContent = i18n.pieces(sum(lines, (l) => l.qty));
      this.$('[data-expected]').textContent = this.expected(i18n);
      this.showCompany(i18n);
    }

    showCompany(i18n) {
      const { status = '', name } = this.registered ?? {};
      const line = this.$('.checkout__lookup');
      const note = this.$('.checkout__tax-note');
      const foreign = Boolean(this.vat) && this.vat.country !== SELLER_COUNTRY;
      line.dataset.state = status;
      line.textContent = status && i18n.t(`checkout.${status === 'valid' && !name ? 'lookupNameless' : LOOKUP_TEXTS[status]}`, { name });
      this.$('.checkout__total-row--tax').hidden = !this.business;
      this.$('.checkout__total-row--tax .checkout__total-label').textContent = i18n.t('checkout.vatRate', { rate: this.vatExempt ? 0 : VAT_RATE });
      note.hidden = !foreign || status === 'checking';
      note.textContent = i18n.t(this.vatExempt ? 'checkout.noteExempt' : this.intraCommunity ? 'checkout.noteUnconfirmed' : 'checkout.noteBelgium', { rate: VAT_RATE });
    }

    expected(i18n) {
      const [from, to] = this.ctx.catalog.data.delivery.weeks.map((w) => new Date(Date.now() + w * 7 * DAY_MS));
      const date = new Intl.DateTimeFormat(document.documentElement.lang, { day: 'numeric', month: 'long' });
      return i18n.t('checkout.expected', { from: date.format(from), to: date.format(to) });
    }
  },
);

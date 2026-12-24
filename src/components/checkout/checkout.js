import { FwElement, page } from '../../js/element.js';
import { cart, details, stock } from '../../js/store.js';
import { sum } from '../../js/catalog.js';
import { checkoutErrors, checkoutLines } from './checkout.template.js';
import '../address/address.js';

const REMEMBERED = [
  ...['email', 'phone', 'name', 'country', 'address', 'address2', 'postcode', 'city', 'same-billing'],
  ...['billing-name', 'billing-country', 'billing-address', 'billing-postcode', 'billing-city'],
];
const DAY_MS = 86_400_000;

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
      this.on('change', '[name="same-billing"]', () => this.syncBilling());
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

    async submit() {
      const submit = this.$('.checkout__submit');
      submit.disabled = true;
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

    async postOrder() {
      const lines = this.ctx.catalog.groups(cart.lines).flatMap((g) => g.lines).filter((l) => l.qty > 0).map((l) => [l.key, l.qty]);
      const values = valuesOf(this.controls.filter((el) => !el.matches(':disabled') && el.name !== 'remember'));
      const response = await fetch(new URL('../../api/order', import.meta.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ locale: this.ctx.locale, lines: Object.fromEntries(lines), details: values }),
      });
      return response.json();
    }

    failureText(result) {
      const { i18n, catalog } = this.ctx;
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
      const { i18n, catalog } = this.ctx;
      const groups = catalog.groups(cart.lines);
      const all = groups.flatMap((g) => g.lines).filter((l) => l.qty > 0);
      const lines = all.filter((l) => !this.soldOut.has(l.config.product));
      this.showWhen(all.length === 0 ? 'empty' : 'filled');
      const subtotal = sum(lines, (l) => l.price * l.qty);
      const total = subtotal + catalog.data.delivery.price;
      this.$('.checkout__lines').innerHTML = checkoutLines(this.ctx, groups, this.soldOut);
      if (!this.$('.checkout__sold-out').hidden) this.showSoldOut();
      this.$('[data-subtotal]').textContent = i18n.money(subtotal);
      this.$$('[data-total]').forEach((el) => (el.textContent = i18n.money(total)));
      this.$('[data-count]').textContent = i18n.pieces(sum(lines, (l) => l.qty));
      this.$('[data-expected]').textContent = this.expected(i18n);
    }

    expected(i18n) {
      const [from, to] = this.ctx.catalog.data.delivery.weeks.map((w) => new Date(Date.now() + w * 7 * DAY_MS));
      const date = new Intl.DateTimeFormat(document.documentElement.lang, { day: 'numeric', month: 'long' });
      return i18n.t('checkout.expected', { from: date.format(from), to: date.format(to) });
    }
  },
);

import { FwElement, page } from '../../js/element.js';
import { cart, config, stock } from '../../js/store.js';
import { describe, productOfKey } from '../../js/catalog.js';
import { fill } from '../../js/i18n.js';
import { productCardOthers } from './product-card.template.js';

const LOW_STOCK = 3;

customElements.define(
  'fw-product-card',
  class extends FwElement {
    setup() {
      const id = this.dataset.config;
      this.on('click', '[data-height]', (e, el) => (el.dataset.height === 'custom' ? this.custom() : this.pick({ height: Number(el.dataset.height), custom: undefined })));
      this.on('click', '[data-finish]', (e, el) => this.pick({ finish: el.dataset.finish }));
      this.on('click', '[data-line]', (e, el) => this.pickLine(el.dataset.line));
      addEventListener('config:change', (e) => e.detail.id === id && this.reflect(e.detail.value), { signal: this.signal });
      addEventListener('cart:change', () => this.hasCartLines() && this.current().then((c) => this.reflect(c)), { signal: this.signal });
      this.on('pointerover', null, (e) => e.pointerType === 'mouse' && this.showAltImage());
      this.on('focusin', '.product-card__media', () => this.showAltImage());
      if (this.$('.product-card__stock')) this.showStock();
      if (config.get(id)) this.reflect(config.get(id));
      else if (this.hasCartLines()) this.current().then((c) => this.reflect(c));
    }

    showAltImage() {
      const alt = this.$('.product-card__alt-image[data-src]');
      if (!alt) return;
      alt.src = alt.dataset.src;
      delete alt.dataset.src;
    }

    showStock() {
      const line = this.$('.product-card__stock');
      const show = () => {
        const level = stock.of({ id: this.dataset.product, stocked: true });
        line.hidden = !(level > 0 && level <= LOW_STOCK);
        if (!line.hidden) line.textContent = fill(line.dataset.label, { count: level });
      };
      addEventListener('stock:change', show, { signal: this.signal });
      show();
      stock.refresh();
    }

    hasCartLines() {
      return Boolean(this.$('.product-card__elsewhere')) && Object.keys(cart.lines).some((key) => productOfKey(key) === this.dataset.product);
    }

    async current() {
      const { catalog } = await page();
      return config.get(this.dataset.config) || catalog.defaults(catalog.product(this.dataset.product), this.prerenderedSeed());
    }

    prerenderedSeed() {
      const height = this.$('.product-card__height[aria-pressed="true"]')?.dataset.height;
      return { finish: this.$('.swatch[aria-pressed="true"]')?.dataset.finish, height: Number(height) || undefined };
    }

    async pick(patch) {
      const next = { ...(await this.current()), ...patch };
      if (!next.custom) delete next.custom;
      config.set(this.dataset.config, next);
    }

    async custom() {
      const [{ catalog }, dialog, c] = await Promise.all([page(), import('../custom-size/custom-size.js'), this.current()]);
      const p = catalog.product(this.dataset.product);
      config.set(this.dataset.config, { ...c, custom: catalog.customStart(p, c) });
      dialog.open(this.dataset.config);
    }

    async reflect(c) {
      const { catalog, i18n } = await page();
      const d = describe(catalog, i18n, c);
      this.$('.product-card__option').textContent = `${d.finish}, ${d.size}`;
      this.$('.product-card__price').textContent = i18n.money(catalog.price(c));
      for (const el of this.$$('[data-height]')) el.ariaPressed = String(c.custom ? el.dataset.height === 'custom' : Number(el.dataset.height) === c.height);
      for (const el of this.$$('[data-finish]')) el.ariaPressed = String(el.dataset.finish === c.finish);
      const control = this.$('fw-cart-control');
      if (control) control.dataset.key = catalog.lineKey(c);
      this.markCart(catalog, i18n, c);
    }

    markCart(catalog, i18n, c) {
      const elsewhere = this.$('.product-card__elsewhere');
      if (!elsewhere) return;
      const current = catalog.lineKey(c);
      const lines = catalog.groups(cart.lines).find((g) => g.product.id === c.product)?.lines || [];
      const others = lines.filter((l) => l.qty > 0 && l.key !== current);
      const many = others.length > 1;
      const jump = this.$('.product-card__jump');
      const list = this.$('.product-card__others');
      jump.classList.toggle('product-card__jump--many', many);
      jump.toggleAttribute('popovertarget', many);
      if (many) jump.setAttribute('popovertarget', list.id);
      if (many) delete jump.dataset.line;
      else if (others.length) jump.dataset.line = others[0].key;
      this.$('.product-card__jump-text').textContent = this.jumpText(catalog, i18n, c, others);
      this.$('.product-card__others-list').innerHTML = many ? productCardOthers({ catalog, i18n }, this.dataset.instance, others) : '';
      if (!many && list.matches(':popover-open')) list.hidePopover();
      const hadFocus = elsewhere.contains(document.activeElement);
      elsewhere.hidden = others.length === 0;
      if (hadFocus && elsewhere.hidden) this.$('[data-height][aria-pressed="true"]')?.focus();
    }

    jumpText(catalog, i18n, c, others) {
      if (others.length > 1) return i18n.t('productCard.alsoInCartMany', { count: others.length });
      if (!others.length) return '';
      return i18n.t('productCard.alsoInCart', { item: this.otherItem(catalog, i18n, c, others[0]) });
    }

    async pickLine(key) {
      const { catalog } = await page();
      const c = catalog.parseKey(key);
      if (!c) return;
      this.$('.product-card__others').hidePopover?.();
      config.set(this.dataset.config, c);
    }

    otherItem(catalog, i18n, c, line) {
      const d = describe(catalog, i18n, line.config);
      const item = line.config.finish === c.finish ? d.size : `${d.finish}, ${d.size}`;
      return line.qty > 1 ? `${line.qty} × ${item}` : item;
    }
  },
);

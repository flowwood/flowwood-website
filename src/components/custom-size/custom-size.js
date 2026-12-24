import { FwElement, page } from '../../js/element.js';
import { stockLeft } from '../../js/catalog.js';
import { cart, config, stock } from '../../js/store.js';
import { b, customSizeBody } from './custom-size.template.js';

export async function open(configId) {
  const { i18n, catalog } = await page();
  const dialog = document.getElementById(b.id());
  const c = config.get(configId);
  if (!dialog || !c) return;
  const product = catalog.product(c.product);
  dialog.dataset.config = configId;
  dialog.setAttribute('aria-label', i18n.t('common.customSizeFor', { name: product.name }));
  dialog.innerHTML = customSizeBody({ i18n, catalog }, { product, config: c, configId, soldOut: stockLeft(stock.of(product), product.id, cart.lines) === 0 });
  if (!dialog.open) dialog.showModal();
}

customElements.define(
  'fw-custom-size',
  class extends FwElement {
    async setup() {
      this.dialog = this.closest('dialog');
      this.on('click', null, (e) => e.target === this.dialog && this.dialog.close(), this.dialog);
      this.on('click', '[data-close]', () => this.dialog.close());
      this.on('click', '[data-finish]', (e, el) => this.update({ finish: el.dataset.finish }));
      this.on('click', '[data-step]', (e, el) => this.step(el.dataset.dim, Number(el.dataset.step)));
      this.on('click', '[data-add]', () => this.add());
      this.on('input', 'input[data-dim]', (e, input) => this.type(input));
      this.ctx = await page();
      const { customSize } = this.ctx.catalog;
      this.range = { h: customSize.height, w: customSize.width };
    }

    current() {
      return config.get(this.dialog.dataset.config);
    }

    update(patch) {
      const c = this.current();
      const next = { ...c, ...patch, custom: { ...c.custom, ...patch.custom } };
      config.set(this.dialog.dataset.config, next);
      this.reflect(next);
    }

    step(dim, direction) {
      const { catalog } = this.ctx;
      const r = this.range[dim];
      const v = Number(this.current().custom[dim]) || r.min;
      this.update({ custom: { [dim]: catalog.clamp(v + direction * r.step, r) } });
    }

    type(input) {
      const n = parseInt(input.value.replace(/\D/g, ''), 10);
      this.update({ custom: { [input.dataset.dim]: Number.isNaN(n) ? '' : n } });
    }

    add() {
      cart.add(this.ctx.catalog.lineKey(this.current()));
      this.dialog.close();
    }

    reflect(c) {
      const { catalog, i18n } = this.ctx;
      const p = catalog.product(c.product);
      const finish = i18n.loc(catalog.finish(p, c.finish).name);
      for (const el of this.$$('.custom-size__finish')) el.textContent = finish;
      for (const el of this.$$('[data-finish]')) el.ariaPressed = String(el.dataset.finish === c.finish);
      for (const dim of ['h', 'w']) {
        const raw = c.custom[dim];
        const ok = catalog.inRange(raw, this.range[dim]);
        const input = this.$(`input[data-dim="${dim}"]`);
        if (input.value !== String(raw)) input.value = raw;
        input.ariaInvalid = String(!ok);
        input.closest('.custom-size__field').classList.toggle('custom-size__field--invalid', !ok);
      }
      this.$('.custom-size__dims').textContent = catalog.outerDimensions(p, catalog.customDims(c), i18n);
      this.$('.custom-size__price').textContent = i18n.money(catalog.price(c));
    }
  },
);

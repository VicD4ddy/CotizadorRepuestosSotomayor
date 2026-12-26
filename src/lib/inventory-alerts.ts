import { Kit, Product } from '@/types';

export type InventoryAlertId =
  | 'low_stock'
  | 'zero_cost'
  | 'zero_price'
  | 'negative_margin'
  | 'zero_margin'
  | 'no_image_with_cost'
  | 'no_image'
  | 'no_description'
  | 'no_category'
  | 'no_kit'
  | 'suggested_not_selected';

export const INVENTORY_ALERT_LABELS: Record<InventoryAlertId, string> = {
  low_stock: 'Stock mínimo alcanzado',
  zero_cost: 'Costo en $0',
  zero_price: 'Precio de venta en $0',
  negative_margin: 'Margen negativo (Costo > Precio)',
  zero_margin: 'Costo igual al precio (Sin margen)',
  no_image_with_cost: 'Sin imagen (con costo)',
  no_image: 'Productos sin imagen',
  no_description: 'Sin descripción',
  no_category: 'Sin categoría asignada',
  no_kit: 'Sin motor/tren asignado',
  suggested_not_selected: 'Sugeridos sin seleccionar',
};

export const INVENTORY_ALERT_BANNER_CLASSES: Record<InventoryAlertId, string> = {
  low_stock: 'bg-rose-50 border-rose-200 text-rose-800',
  zero_cost: 'bg-red-50 border-red-200 text-red-800',
  zero_price: 'bg-orange-50 border-orange-200 text-orange-800',
  negative_margin: 'bg-red-50 border-red-200 text-red-800',
  zero_margin: 'bg-amber-50 border-amber-200 text-amber-800',
  no_image_with_cost: 'bg-orange-50 border-orange-200 text-orange-800',
  no_image: 'bg-amber-50 border-amber-200 text-amber-800',
  no_description: 'bg-blue-50 border-blue-200 text-blue-800',
  no_category: 'bg-slate-100 border-slate-300 text-slate-800',
  no_kit: 'bg-slate-100 border-slate-300 text-slate-800',
  suggested_not_selected: 'bg-emerald-50 border-emerald-200 text-emerald-800',
};

export interface CompiledKitMatcher {
  id: string;
  kitLower: string;
  brand: string;
  isChevrolet: boolean;
  specificModels: string[];
  identifierPairs: Array<[string, string]>;
}

const SPECIFIC_MODEL_TOKENS = ['spark', 'aveo', 'optra', 'dmax'];
const IDENTIFIER_MODEL_TOKENS = [
  'spark',
  'aveo',
  'optra',
  'dmax',
  'explorer',
  'bronco',
  'f150',
  'blazer',
  'grand cherokee',
];

export function compileKitMatchers(kits: Array<Pick<Kit, 'id' | 'name'>>): CompiledKitMatcher[] {
  const compiled: CompiledKitMatcher[] = [];

  for (const kit of kits) {
    const kitLower = (kit.name || '').toLowerCase();
    const words = kitLower.replace(/[()]/g, ' ').split(/[\s/-]+/).filter(Boolean);
    const brand = words[0] || '';
    const specificModels = words.filter((w) => SPECIFIC_MODEL_TOKENS.includes(w));
    const identifierPairs: Array<[string, string]> = [];

    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      if (/\d/.test(w) || IDENTIFIER_MODEL_TOKENS.includes(w)) {
        identifierPairs.push([w, w.replace(/l$/, '')]);
      }
    }

    compiled.push({
      id: kit.id,
      kitLower,
      brand,
      isChevrolet: brand === 'chevrolet',
      specificModels,
      identifierPairs,
    });
  }

  return compiled;
}

export function hasProductNoImage(product: Product): boolean {
  return !product.image_url && (!product.image_urls || product.image_urls.length === 0);
}

export function compareNoImageWithCost(a: Product, b: Product): number {
  const costDiff = (b.cost ?? 0) - (a.cost ?? 0);
  if (costDiff !== 0) return costDiff;
  const stockDiff = (b.stock ?? 0) - (a.stock ?? 0);
  if (stockDiff !== 0) return stockDiff;
  return (a.name || '').localeCompare(b.name || '');
}

export function hasSuggestedKitNotSelected(
  product: Product,
  compiledKits: CompiledKitMatcher[]
): boolean {
  if (!product.name || product.name.trim().length < 3 || compiledKits.length === 0) return false;
  const prodLower = product.name.toLowerCase();
  const kitItems = product.kit_items;
  const selectedKitIds =
    kitItems && kitItems.length > 0 ? new Set(kitItems.map((item) => item.kit_id)) : null;

  for (let i = 0; i < compiledKits.length; i++) {
    const kit = compiledKits[i];
    if (selectedKitIds && selectedKitIds.has(kit.id)) continue;

    if (kit.kitLower && prodLower.includes(kit.kitLower)) {
      return true;
    }

    if (!kit.brand || kit.identifierPairs.length === 0) continue;

    let brandMatches = prodLower.includes(kit.brand);
    if (!brandMatches && kit.isChevrolet) {
      brandMatches = prodLower.includes('chevy');
    }

    if (!brandMatches && kit.specificModels.length > 0) {
      for (let j = 0; j < kit.specificModels.length; j++) {
        if (prodLower.includes(kit.specificModels[j])) {
          brandMatches = true;
          break;
        }
      }
    }

    if (!brandMatches) continue;

    for (let j = 0; j < kit.identifierPairs.length; j++) {
      const [id, cleanId] = kit.identifierPairs[j];
      if (prodLower.includes(id) || prodLower.includes(cleanId)) {
        return true;
      }
    }
  }

  return false;
}

export interface InventoryAlertContext {
  defaultMinStock: number;
  noDescriptionIds: Set<string>;
  compiledKits: CompiledKitMatcher[];
}

export function matchesInventoryAlert(
  product: Product,
  alertId: InventoryAlertId,
  ctx: InventoryAlertContext
): boolean {
  switch (alertId) {
    case 'low_stock': {
      if (!product.price_usd || product.price_usd <= 0) return false;
      const min =
        product.min_stock !== undefined && product.min_stock !== null && product.min_stock > 0
          ? product.min_stock
          : ctx.defaultMinStock || 0;
      return min > 0 && (product.stock ?? 0) <= min;
    }
    case 'zero_cost':
      return !product.cost || product.cost === 0;
    case 'zero_price':
      return !product.price_usd || product.price_usd === 0;
    case 'negative_margin':
      return product.cost > 0 && product.price_usd > 0 && product.cost > product.price_usd;
    case 'zero_margin':
      return product.cost > 0 && product.price_usd > 0 && product.cost === product.price_usd;
    case 'no_image_with_cost':
      return hasProductNoImage(product) && (product.cost ?? 0) > 0;
    case 'no_image':
      return hasProductNoImage(product);
    case 'no_description':
      return ctx.noDescriptionIds.has(product.id);
    case 'no_category':
      return !product.category_id;
    case 'no_kit':
      return !product.kit_items || product.kit_items.length === 0;
    case 'suggested_not_selected':
      return hasSuggestedKitNotSelected(product, ctx.compiledKits);
    default:
      return true;
  }
}

let pendingAlertId: InventoryAlertId | null = null;

export function dispatchApplyInventoryAlert(alertId: InventoryAlertId): void {
  pendingAlertId = alertId;
  window.dispatchEvent(new CustomEvent('navigate-tab', { detail: { tab: 'inventory' } }));
  window.dispatchEvent(new CustomEvent('apply-inventory-alert', { detail: { alertId } }));
}

export function consumePendingInventoryAlert(): InventoryAlertId | null {
  const alertId = pendingAlertId;
  pendingAlertId = null;
  return alertId;
}

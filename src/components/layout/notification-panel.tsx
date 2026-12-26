'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { ImageOff, FileText, DollarSign, Tag, AlertTriangle, X, ChevronRight, ArrowLeft, Unlink, Sparkles, PackageX, Bell, Filter, Loader2 } from 'lucide-react';
import { useProducts, useKitNames, useDefaultMinStock, useProductsWithoutDescription } from '@/hooks/use-supabase';
import { Product } from '@/types';
import {
  type InventoryAlertId,
  compileKitMatchers,
  hasProductNoImage,
  hasSuggestedKitNotSelected,
  compareNoImageWithCost,
  dispatchApplyInventoryAlert,
} from '@/lib/inventory-alerts';

interface NotificationItem {
  id: InventoryAlertId;
  icon: React.ReactNode;
  label: string;
  count: number;
  color: string;
  bgColor: string;
  severity: 'critical' | 'warning' | 'info';
  products: Product[];
}

export function NotificationPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [expandedAlert, setExpandedAlert] = useState<NotificationItem | null>(null);
  const [suggestedRequested, setSuggestedRequested] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const { data: products = [] } = useProducts();
  const { data: kitNames = [], isFetching: isFetchingKitNames } = useKitNames(suggestedRequested);
  const { data: noDescription = [] } = useProductsWithoutDescription(isOpen);
  const { data: defaultMinStock = 0 } = useDefaultMinStock();

  const compiledKits = useMemo(() => compileKitMatchers(kitNames), [kitNames]);

  // Computed strictly on demand so clicking the bell renders immediately with zero CPU stall
  const suggestedNotSelected = useMemo(() => {
    if (!suggestedRequested || products.length === 0 || compiledKits.length === 0) return [];
    return products.filter((p) => hasSuggestedKitNotSelected(p, compiledKits));
  }, [suggestedRequested, products, compiledKits]);

  // Close on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setExpandedAlert(null);
      }
    }
    if (isOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Single-pass memoized product alert classification
  const productAlerts = useMemo(() => {
    const noImage: Product[] = [];
    const noImageWithCost: Product[] = [];
    const zeroCost: Product[] = [];
    const zeroPrice: Product[] = [];
    const noCategory: Product[] = [];
    const noKit: Product[] = [];
    const costEqualsPrice: Product[] = [];
    const costGreaterThanPrice: Product[] = [];
    const lowStock: Product[] = [];
    let outOfStockCount = 0;

    for (const p of products) {
      const hasNoImage = hasProductNoImage(p);
      if (hasNoImage) {
        noImage.push(p);
        if ((p.cost ?? 0) > 0) noImageWithCost.push(p);
      }
      if (!p.cost || p.cost === 0) zeroCost.push(p);
      if (!p.price_usd || p.price_usd === 0) zeroPrice.push(p);
      if (!p.category_id) noCategory.push(p);
      if (!p.kit_items || p.kit_items.length === 0) noKit.push(p);
      if (p.cost > 0 && p.price_usd > 0) {
        if (p.cost === p.price_usd) costEqualsPrice.push(p);
        else if (p.cost > p.price_usd) costGreaterThanPrice.push(p);
      }
      if (p.price_usd && p.price_usd > 0) {
        const min = (p.min_stock !== undefined && p.min_stock !== null && p.min_stock > 0)
          ? p.min_stock
          : (defaultMinStock || 0);
        if (min > 0 && (p.stock ?? 0) <= min) {
          lowStock.push(p);
          if ((p.stock ?? 0) <= 0) outOfStockCount += 1;
        }
      }
    }

    noImageWithCost.sort(compareNoImageWithCost);

    return {
      noImage,
      noImageWithCost,
      zeroCost,
      zeroPrice,
      noCategory,
      noKit,
      costEqualsPrice,
      costGreaterThanPrice,
      lowStock,
      outOfStockCount,
    };
  }, [products, defaultMinStock]);

  const { notifications, totalAlerts, criticalCount } = useMemo(() => {
    const items: NotificationItem[] = [];
    const {
      noImage,
      noImageWithCost,
      zeroCost,
      zeroPrice,
      noCategory,
      noKit,
      costEqualsPrice,
      costGreaterThanPrice,
      lowStock,
      outOfStockCount,
    } = productAlerts;

    if (lowStock.length > 0) {
      items.push({
        id: 'low_stock',
        icon: <PackageX className="w-4 h-4" />,
        label: outOfStockCount > 0
          ? `Stock mínimo alcanzado (${outOfStockCount} agotado${outOfStockCount > 1 ? 's' : ''})`
          : 'Stock mínimo alcanzado',
        count: lowStock.length,
        color: outOfStockCount > 0 ? 'text-rose-600' : 'text-amber-600',
        bgColor: outOfStockCount > 0 ? 'bg-rose-50' : 'bg-amber-50',
        severity: outOfStockCount > 0 ? 'critical' : 'warning',
        products: lowStock,
      });
    }

    if (zeroCost.length > 0) {
      items.push({
        id: 'zero_cost',
        icon: <DollarSign className="w-4 h-4" />,
        label: 'Costo en $0',
        count: zeroCost.length,
        color: 'text-red-600',
        bgColor: 'bg-red-50',
        severity: 'critical',
        products: zeroCost,
      });
    }

    if (zeroPrice.length > 0) {
      items.push({
        id: 'zero_price',
        icon: <DollarSign className="w-4 h-4" />,
        label: 'Precio de venta en $0',
        count: zeroPrice.length,
        color: 'text-orange-600',
        bgColor: 'bg-orange-50',
        severity: 'critical',
        products: zeroPrice,
      });
    }

    if (costGreaterThanPrice.length > 0) {
      items.push({
        id: 'negative_margin',
        icon: <AlertTriangle className="w-4 h-4" />,
        label: 'Margen negativo (Costo > Precio)',
        count: costGreaterThanPrice.length,
        color: 'text-red-600',
        bgColor: 'bg-red-50',
        severity: 'critical',
        products: costGreaterThanPrice,
      });
    }

    if (costEqualsPrice.length > 0) {
      items.push({
        id: 'zero_margin',
        icon: <AlertTriangle className="w-4 h-4" />,
        label: 'Costo igual al precio (Sin margen)',
        count: costEqualsPrice.length,
        color: 'text-amber-600',
        bgColor: 'bg-amber-50',
        severity: 'warning',
        products: costEqualsPrice,
      });
    }

    if (noImageWithCost.length > 0) {
      items.push({
        id: 'no_image_with_cost',
        icon: <ImageOff className="w-4 h-4" />,
        label: 'Sin imagen (con costo)',
        count: noImageWithCost.length,
        color: 'text-orange-600',
        bgColor: 'bg-orange-50',
        severity: 'warning',
        products: noImageWithCost,
      });
    }

    if (noImage.length > 0) {
      items.push({
        id: 'no_image',
        icon: <ImageOff className="w-4 h-4" />,
        label: 'Productos sin imagen',
        count: noImage.length,
        color: 'text-amber-600',
        bgColor: 'bg-amber-50',
        severity: 'warning',
        products: noImage,
      });
    }

    if (noDescription.length > 0) {
      items.push({
        id: 'no_description',
        icon: <FileText className="w-4 h-4" />,
        label: 'Sin descripción',
        count: noDescription.length,
        color: 'text-blue-600',
        bgColor: 'bg-blue-50',
        severity: 'info',
        products: noDescription,
      });
    }

    if (noCategory.length > 0) {
      items.push({
        id: 'no_category',
        icon: <Tag className="w-4 h-4" />,
        label: 'Sin categoría asignada',
        count: noCategory.length,
        color: 'text-slate-600',
        bgColor: 'bg-slate-50',
        severity: 'info',
        products: noCategory,
      });
    }

    if (noKit.length > 0) {
      items.push({
        id: 'no_kit',
        icon: <Unlink className="w-4 h-4" />,
        label: 'Sin motor/tren asignado',
        count: noKit.length,
        color: 'text-purple-600',
        bgColor: 'bg-purple-50',
        severity: 'info',
        products: noKit,
      });
    }

    if (suggestedNotSelected.length > 0) {
      items.push({
        id: 'suggested_not_selected',
        icon: <Sparkles className="w-4 h-4" />,
        label: 'Sugeridos sin seleccionar',
        count: suggestedNotSelected.length,
        color: 'text-emerald-600',
        bgColor: 'bg-emerald-50',
        severity: 'info',
        products: suggestedNotSelected,
      });
    }

    let total = 0;
    let critical = 0;
    for (const n of items) {
      total += n.count;
      if (n.severity === 'critical') critical += n.count;
    }

    return { notifications: items, totalAlerts: total, criticalCount: critical };
  }, [productAlerts, suggestedNotSelected, noDescription]);

  const handleToggle = () => {
    setIsOpen(!isOpen);
    setExpandedAlert(null);
  };

  const handleFilterInTable = (alertId: InventoryAlertId) => {
    dispatchApplyInventoryAlert(alertId);
    setIsOpen(false);
    setExpandedAlert(null);
  };

  return (
    <div className="relative" ref={panelRef}>
      {/* Bell Button */}
      <button
        onClick={handleToggle}
        className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors relative cursor-pointer"
        title="Alertas y Notificaciones"
      >
        <Bell className="w-4 h-4" />
        {totalAlerts > 0 && (
          <span className={`absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] flex items-center justify-center text-[9px] font-bold font-mono tabular-nums text-white rounded-full px-1 ${
            criticalCount > 0 ? 'bg-red-500' : 'bg-amber-500'
          }`}>
            {notifications.length}
          </span>
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="absolute right-0 top-[42px] w-[380px] bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">

          {/* === DETAIL VIEW: product list for selected alert === */}
          {expandedAlert ? (
            <>
              <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-100 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setExpandedAlert(null)}
                  className="w-6 h-6 rounded-sm flex items-center justify-center hover:bg-slate-200 transition-colors text-slate-500 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  title="Volver a alertas"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className={`w-6 h-6 rounded-sm flex items-center justify-center shrink-0 ${expandedAlert.bgColor} ${expandedAlert.color}`}>
                  {expandedAlert.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-[12.5px] font-bold text-slate-800 block truncate">{expandedAlert.label}</span>
                </div>
                <span className={`text-[11px] font-bold font-mono tabular-nums shrink-0 ${expandedAlert.color}`}>{expandedAlert.count}</span>
                <button
                  type="button"
                  onClick={() => handleFilterInTable(expandedAlert.id)}
                  className="px-2 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  title="Aplicar esta alerta como filtro en la tabla de inventario"
                >
                  <Filter className="w-3 h-3" />
                  <span>Filtrar en tabla</span>
                </button>
              </div>

              <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-100">
                {expandedAlert.products.slice(0, 50).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      // Navigate to inventory tab first, then open product
                      window.dispatchEvent(new CustomEvent('navigate-tab', { detail: { tab: 'inventory' } }));
                      setTimeout(() => {
                        window.dispatchEvent(new CustomEvent('open-product', { detail: { productId: p.id } }));
                      }, 100);
                      setIsOpen(false);
                      setExpandedAlert(null);
                    }}
                    className="w-full px-4 py-2.5 hover:bg-emerald-50 transition-colors text-left group"
                  >
                    <p className="text-[12px] font-semibold text-slate-800 truncate group-hover:text-emerald-700">{p.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono tabular-nums text-[10px] text-slate-400 bg-slate-100 px-1 rounded">{p.code}</span>
                      {(() => {
                        const min = (p.min_stock !== undefined && p.min_stock !== null && p.min_stock > 0)
                          ? p.min_stock
                          : (defaultMinStock || 0);
                        if (!min || min <= 0) return null;
                        return (
                          <span className={`text-[10px] font-bold font-mono tabular-nums px-1.5 py-0.5 rounded ${
                            (p.stock ?? 0) <= 0 
                              ? 'bg-rose-100 text-rose-700 border border-rose-200' 
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                            Stock: {p.stock ?? 0} (Mín: {min})
                          </span>
                        );
                      })()}
                      {p.cost !== undefined && p.cost > 0 && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400">Costo: ${p.cost.toFixed(2)}</span>
                      )}
                      {p.price_usd !== undefined && p.price_usd > 0 && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400">| Venta: ${p.price_usd.toFixed(2)}</span>
                      )}
                    </div>
                  </button>
                ))}
                {expandedAlert.products.length > 50 && (
                  <button
                    type="button"
                    onClick={() => handleFilterInTable(expandedAlert.id)}
                    className="w-full px-4 py-2.5 text-center text-[11.5px] font-semibold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/80 transition-colors flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                  >
                    <Filter className="w-3 h-3" />
                    <span className="font-mono tabular-nums">
                      Ver todos los {expandedAlert.count} productos en la tabla →
                    </span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {/* === MAIN VIEW: alert list === */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  <span className="text-[13px] font-bold text-slate-800">Alertas del Inventario</span>
                </div>
                <button onClick={() => { setIsOpen(false); setExpandedAlert(null); }} className="text-slate-400 hover:text-slate-600">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {notifications.length === 0 ? (
                <div className="p-6 text-center">
                  <div className="w-10 h-10 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-2 text-emerald-500">
                    <Bell className="w-5 h-5 text-emerald-500" />
                  </div>
                  <p className="text-[13px] font-medium text-slate-700">¡Todo en orden!</p>
                  <p className="text-[11px] text-slate-400">No hay alertas pendientes.</p>
                </div>
              ) : (
                <div className="max-h-[350px] overflow-y-auto divide-y divide-slate-100">
                  {notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className="flex items-center gap-2 pr-3 hover:bg-slate-50 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedAlert(notif)}
                        className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                      >
                        <div className={`w-8 h-8 rounded-md flex items-center justify-center ${notif.bgColor} ${notif.color} shrink-0`}>
                          {notif.icon}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-semibold text-slate-800 truncate">{notif.label}</p>
                          <p className="text-[10px] font-mono tabular-nums text-slate-400">
                            {notif.count} producto{notif.count !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`text-[13px] font-bold font-mono tabular-nums ${notif.color}`}>{notif.count}</span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFilterInTable(notif.id)}
                        className="w-7 h-7 rounded-sm border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 text-slate-400 flex items-center justify-center shrink-0 transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        title="Filtrar en la tabla de inventario"
                        aria-label={`Filtrar ${notif.label} en la tabla`}
                      >
                        <Filter className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  {/* On-demand suggested kits analysis row */}
                  {(!suggestedRequested || isFetchingKitNames) && (
                    <div className="flex items-center gap-2 pr-3 hover:bg-slate-50 transition-colors">
                      <button
                        type="button"
                        onClick={() => setSuggestedRequested(true)}
                        disabled={isFetchingKitNames}
                        className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-3 text-left cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                      >
                        <div className="w-8 h-8 rounded-md flex items-center justify-center bg-emerald-50 text-emerald-600 shrink-0">
                          {isFetchingKitNames ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Sparkles className="w-4 h-4" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-semibold text-slate-800 truncate">
                            Sugeridos sin seleccionar
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {isFetchingKitNames ? 'Analizando kits...' : 'Bajo demanda · clic para analizar'}
                          </p>
                        </div>
                        {!isFetchingKitNames && (
                          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-sm shrink-0">
                            Analizar
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFilterInTable('suggested_not_selected')}
                        className="w-7 h-7 rounded-sm border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 text-slate-400 flex items-center justify-center shrink-0 transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        title="Filtrar Sugeridos sin seleccionar en la tabla"
                        aria-label="Filtrar Sugeridos sin seleccionar en la tabla"
                      >
                        <Filter className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {suggestedRequested && !isFetchingKitNames && suggestedNotSelected.length === 0 && (
                    <div className="flex items-center gap-3 px-4 py-2.5 text-slate-400 bg-slate-50/40">
                      <div className="w-8 h-8 rounded-md flex items-center justify-center bg-slate-100 text-slate-400 shrink-0">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-medium text-slate-500 truncate">
                          Sugeridos sin seleccionar
                        </p>
                        <p className="text-[10px] font-mono tabular-nums text-slate-400">0 pendientes</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {notifications.length > 0 && (
                <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50">
                  <p className="text-[10px] font-mono tabular-nums text-slate-400 text-center">
                    {totalAlerts.toLocaleString()} alerta{totalAlerts !== 1 ? 's' : ''} en {products.length.toLocaleString()} productos
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import { useState, useMemo, useEffect, useCallback, useRef, startTransition } from 'react';
import dynamic from 'next/dynamic';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
  type SortingState,
} from '@tanstack/react-table';
import Fuse from 'fuse.js';
import { Product } from '@/types';
import { useProducts, useBcvRate, useCategories, useBcvMultiplier, useUpdateProduct, useBrands, useBulkDeleteProducts, useDefaultMinStock, useKitNames, useProductsWithoutDescription } from '@/hooks/use-supabase';
import { useCartStore } from '@/store/cart-store';
import { Badge } from '@/components/ui/badge';
import { formatUSD, calculateBcvPrice, isMiscellaneousCategory, isMiscellaneousProduct } from '@/lib/utils';
import {
  type InventoryAlertId,
  INVENTORY_ALERT_LABELS,
  INVENTORY_ALERT_BANNER_CLASSES,
  compileKitMatchers,
  matchesInventoryAlert,
  compareNoImageWithCost,
  consumePendingInventoryAlert,
} from '@/lib/inventory-alerts';
import { Search, SlidersHorizontal, Plus, Minus, Image as ImageIcon, ArrowUpDown, Pencil, History, Clock, Save, X, Trash2, CheckSquare, Eye, EyeOff, AlertTriangle, PackageX, PackageMinus, Bell, Check, ClipboardCheck, Loader2, Store, RotateCcw, PlusCircle, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

const ProductFormDialog = dynamic(
  () => import('./product-form-dialog').then((m) => m.ProductFormDialog),
  { ssr: false }
);
const ProductHistoryDialog = dynamic(
  () => import('./product-history-dialog').then((m) => m.ProductHistoryDialog),
  { ssr: false }
);
const ImageGalleryDialog = dynamic(
  () => import('./image-gallery-dialog').then((m) => m.ImageGalleryDialog),
  { ssr: false }
);
const BulkMinStockDialog = dynamic(
  () => import('./bulk-min-stock-dialog').then((m) => m.BulkMinStockDialog),
  { ssr: false }
);

const columnHelper = createColumnHelper<Product>();

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_CATEGORIES: any[] = [];
const EMPTY_BRANDS: any[] = [];
const EMPTY_KIT_NAMES: { id: string; name: string }[] = [];

interface ProductSearchInputProps {
  committedValue: string;
  onCommit: (value: string) => void;
  submitOnEnterOnly: boolean;
  variant: 'desktop' | 'responsive';
}

function ProductSearchInput({
  committedValue,
  onCommit,
  submitOnEnterOnly,
  variant,
}: ProductSearchInputProps) {
  const [draft, setDraft] = useState(committedValue);

  useEffect(() => {
    setDraft(committedValue);
  }, [committedValue]);

  const isDesktop = variant === 'desktop';

  return (
    <div
      className={
        isDesktop
          ? 'relative flex-1 min-w-[160px] max-w-[360px]'
          : 'relative flex-1 min-w-0 md:max-w-[400px]'
      }
    >
      <Search
        className={
          isDesktop
            ? 'absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none'
            : 'absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 shrink-0 pointer-events-none'
        }
      />
      <input
        placeholder="Buscar por SKU, Nombre..."
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (!submitOnEnterOnly) {
            onCommit(next);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onCommit(draft);
          }
        }}
        inputMode="search"
        autoComplete="off"
        className={
          isDesktop
            ? 'w-full pl-8 pr-7 h-9 rounded-sm bg-white border border-slate-200 text-[12.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all'
            : 'w-full pl-9 pr-9 md:pr-8 h-[44px] md:h-[36px] rounded-sm bg-white border border-slate-200 text-[14px] md:text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all'
        }
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft('');
            onCommit('');
          }}
          aria-label="Limpiar búsqueda"
          className={
            isDesktop
              ? 'absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-sm text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'
              : 'absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-sm hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'
          }
        >
          <X className={isDesktop ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        </button>
      )}
    </div>
  );
}

interface ProductTableProps {
  showRecentsOnMount?: boolean;
  isMiscellaneous?: boolean;
  isMinStockAlert?: boolean;
}

export function ProductTable({ showRecentsOnMount, isMiscellaneous, isMinStockAlert }: ProductTableProps) {
  const { data: productsData, isLoading } = useProducts();
  const products = productsData ?? EMPTY_PRODUCTS;
  const { data: bcvRate = 36.5 } = useBcvRate();
  const { data: bcvMultiplier = 1.4 } = useBcvMultiplier();
  const { data: categoriesData } = useCategories();
  const categories = categoriesData ?? EMPTY_CATEGORIES;
  const { data: brandsData } = useBrands();
  const brands = brandsData ?? EMPTY_BRANDS;
  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);

  const cartQtyByProductId = useMemo(
    () => new Map(cartItems.map((item) => [item.product_id, item.quantity])),
    [cartItems]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [displayLimit, setDisplayLimit] = useState(100);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<string>('all');
  const [webStatusFilter, setWebStatusFilter] = useState<string>('all');
  const [wholesaleFilter, setWholesaleFilter] = useState<string>('all');
  const [priceFilter, setPriceFilter] = useState<string>('all');
  const [imageFilter, setImageFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<InventoryAlertId | null>(null);
  const [recentsOnly, setRecentsOnly] = useState(!!showRecentsOnMount);
  const [minStockSubFilter, setMinStockSubFilter] = useState<'all_alert' | 'out_of_stock' | 'low_stock' | 'all_configured'>('all_alert');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [showFilters, setShowFilters] = useState(!!showRecentsOnMount);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [productForHistory, setProductForHistory] = useState<Product | null>(null);
  const [galleryProduct, setGalleryProduct] = useState<Product | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const updateProduct = useUpdateProduct();
  const bulkDelete = useBulkDeleteProducts();
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editCost, setEditCost] = useState('');
  const [editPrice, setEditPrice] = useState('');

  const { data: defaultMinStock = 0 } = useDefaultMinStock();
  const { data: alertKitNamesData, isFetching: isFetchingAlertKits } = useKitNames(
    !isMiscellaneous && !isMinStockAlert && alertFilter === 'suggested_not_selected'
  );
  const alertKitNames = alertKitNamesData ?? EMPTY_KIT_NAMES;
  const { data: noDescriptionProductsData, isFetching: isFetchingNoDesc } = useProductsWithoutDescription(
    !isMiscellaneous && !isMinStockAlert && alertFilter === 'no_description'
  );
  const noDescriptionProducts = noDescriptionProductsData ?? EMPTY_PRODUCTS;
  const compiledAlertKits = useMemo(() => compileKitMatchers(alertKitNames), [alertKitNames]);
  const noDescriptionIds = useMemo(
    () => new Set(noDescriptionProducts.map((p) => p.id)),
    [noDescriptionProducts]
  );
  const [isBulkMinStockOpen, setIsBulkMinStockOpen] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  // Identify categories for Misceláneos (Aceites y Lubricantes)
  const miscCategoryIds = useMemo(() => {
    return categories.filter((c) => isMiscellaneousCategory(c)).map((c) => c.id);
  }, [categories]);

  // Helper to determine effective min stock (individual rule overrides global default)
  // IMPORTANTE: Solo aplica si el producto tiene precio asignado (> 0) para no manchar con productos sin depurar
  const getEffectiveMinStock = useCallback(
    (p: Product) => {
      if (!p.price_usd || p.price_usd <= 0) {
        return { min: 0, isGlobal: false, hasPrice: false };
      }
      if (p.min_stock !== undefined && p.min_stock !== null && p.min_stock > 0) {
        return { min: p.min_stock, isGlobal: false, hasPrice: true };
      }
      if (defaultMinStock && defaultMinStock > 0) {
        return { min: defaultMinStock, isGlobal: true, hasPrice: true };
      }
      return { min: 0, isGlobal: false, hasPrice: true };
    },
    [defaultMinStock]
  );

  // Alert stats for Min Stock View (Solo repuestos con precio asignado)
  const alertStats = useMemo(() => {
    if (!isMinStockAlert) {
      return {
        configuredCount: 0,
        inAlertCount: 0,
        outOfStockCount: 0,
        lowStockCount: 0,
      };
    }

    let configuredCount = 0;
    let inAlertCount = 0;
    let outOfStockCount = 0;
    let lowStockCount = 0;

    for (const p of products) {
      if ((p.price_usd ?? 0) <= 0) continue;
      const min = getEffectiveMinStock(p).min;
      if (min <= 0) continue;
      configuredCount += 1;
      const stock = p.stock ?? 0;
      if (stock <= 0) {
        outOfStockCount += 1;
        inAlertCount += 1;
      } else if (stock <= min) {
        lowStockCount += 1;
        inAlertCount += 1;
      }
    }

    return {
      configuredCount,
      inAlertCount,
      outOfStockCount,
      lowStockCount,
    };
  }, [isMinStockAlert, products, getEffectiveMinStock]);

  // Base products filtered by section if isMiscellaneous or isMinStockAlert is active
  const targetProducts = useMemo(() => {
    if (isMinStockAlert) {
      // Solo productos con precio asignado entran en la pantalla de alertas
      const validProducts = products.filter((p) => (p.price_usd ?? 0) > 0);
      if (minStockSubFilter === 'all_configured') {
        return validProducts.filter((p) => getEffectiveMinStock(p).min > 0);
      }
      if (minStockSubFilter === 'out_of_stock') {
        return validProducts.filter((p) => getEffectiveMinStock(p).min > 0 && (p.stock ?? 0) <= 0);
      }
      if (minStockSubFilter === 'low_stock') {
        return validProducts.filter((p) => {
          const min = getEffectiveMinStock(p).min;
          return min > 0 && (p.stock ?? 0) > 0 && (p.stock ?? 0) <= min;
        });
      }
      return validProducts.filter((p) => {
        const min = getEffectiveMinStock(p).min;
        return min > 0 && (p.stock ?? 0) <= min;
      });
    }
    if (!isMiscellaneous) return products;
    return products.filter(
      (p) => (p.category_id && miscCategoryIds.includes(p.category_id)) || isMiscellaneousProduct(p)
    );
  }, [products, isMiscellaneous, isMinStockAlert, minStockSubFilter, miscCategoryIds, getEffectiveMinStock]);

  // Listen for open-product events from notification panel
  useEffect(() => {
    const handler = (e: Event) => {
      const productId = (e as CustomEvent).detail?.productId;
      if (productId) {
        const found = products.find((p) => p.id === productId);
        if (found) {
          setSelectedProduct(found);
          setIsDialogOpen(true);
        }
      }
    };
    window.addEventListener('open-product', handler);
    return () => window.removeEventListener('open-product', handler);
  }, [products]);

  const commitSearch = useCallback((value: string) => {
    startTransition(() => {
      setSearchQuery(value);
    });
  }, []);

  const applyAlertFilter = useCallback((alertId: InventoryAlertId) => {
    setCategoryFilter('all');
    setBrandFilter('all');
    setStockFilter('all');
    setWebStatusFilter('all');
    setWholesaleFilter('all');
    setPriceFilter('all');
    setImageFilter('all');
    setSearchQuery('');
    setRecentsOnly(false);
    setSorting([]);
    setAlertFilter(alertId);
  }, []);

  // Listen for apply-inventory-alert events from notification panel
  useEffect(() => {
    if (isMiscellaneous || isMinStockAlert) return;

    const pending = consumePendingInventoryAlert();
    if (pending) {
      applyAlertFilter(pending);
    }

    const handler = (e: Event) => {
      const alertId = (e as CustomEvent<{ alertId?: InventoryAlertId }>).detail?.alertId;
      if (alertId) {
        consumePendingInventoryAlert();
        applyAlertFilter(alertId);
      }
    };
    window.addEventListener('apply-inventory-alert', handler);
    return () => window.removeEventListener('apply-inventory-alert', handler);
  }, [isMiscellaneous, isMinStockAlert, applyAlertFilter]);

  // Listen for global-search events from header
  useEffect(() => {
    const handler = (e: Event) => {
      const query = (e as CustomEvent).detail?.query;
      if (typeof query === 'string') {
        startTransition(() => {
          setSearchQuery(query);
        });
        if (query) {
          setShowFilters(true);
        }
      }
    };
    window.addEventListener('global-search', handler);
    return () => window.removeEventListener('global-search', handler);
  }, []);

  // Pre-indexed lowercase fields for sub-3ms multi-word search across SKU, Name & Brand
  const indexedProducts = useMemo(
    () =>
      targetProducts.map((product) => {
        const codeLower = (product.code || '').toLowerCase();
        const nameLower = (product.name || '').toLowerCase();
        const brandLower = (product.brands?.name || '').toLowerCase();
        return {
          product,
          codeLower,
          nameLower,
          combined: `${codeLower} ${nameLower} ${brandLower}`,
        };
      }),
    [targetProducts]
  );

  // Lazy Fuse.js cache — only constructed if direct multi-word search yields 0 matches
  const fuseCacheRef = useRef<{ source: Product[]; instance: Fuse<Product> } | null>(null);
  const getFuseInstance = useCallback(() => {
    if (!fuseCacheRef.current || fuseCacheRef.current.source !== targetProducts) {
      fuseCacheRef.current = {
        source: targetProducts,
        instance: new Fuse(targetProducts, {
          keys: ['code', 'name', 'brands.name'],
          threshold: 0.3,
          ignoreLocation: true,
          includeScore: true,
        }),
      };
    }
    return fuseCacheRef.current.instance;
  }, [targetProducts]);

  const hasDrawerFilters =
    categoryFilter !== 'all' ||
    brandFilter !== 'all' ||
    stockFilter !== 'all' ||
    webStatusFilter !== 'all' ||
    wholesaleFilter !== 'all' ||
    priceFilter !== 'all' ||
    imageFilter !== 'all';

  const isFiltering =
    searchQuery.trim().length > 0 ||
    hasDrawerFilters ||
    Boolean(alertFilter) ||
    recentsOnly;

  const filteredProducts = useMemo(() => {
    const trimmedQuery = searchQuery.trim().toLowerCase();
    let result: Product[];

    if (trimmedQuery) {
      const tokens = trimmedQuery.split(/\s+/).filter(Boolean);
      const ranked: Array<{ product: Product; rank: number }> = [];

      for (let i = 0; i < indexedProducts.length; i++) {
        const entry = indexedProducts[i];
        let allMatch = true;
        for (let t = 0; t < tokens.length; t++) {
          if (!entry.combined.includes(tokens[t])) {
            allMatch = false;
            break;
          }
        }
        if (!allMatch) continue;

        let rank = 5;
        if (entry.codeLower === trimmedQuery) rank = 0;
        else if (entry.codeLower.startsWith(trimmedQuery)) rank = 1;
        else if (entry.codeLower.includes(trimmedQuery)) rank = 2;
        else if (entry.nameLower.startsWith(trimmedQuery)) rank = 3;
        else if (entry.nameLower.includes(trimmedQuery)) rank = 4;

        ranked.push({ product: entry.product, rank });
      }

      if (ranked.length > 0) {
        ranked.sort((a, b) => a.rank - b.rank);
        result = ranked.map((r) => r.product);
      } else if (trimmedQuery.length >= 3) {
        result = getFuseInstance().search(trimmedQuery).map((r) => r.item);
      } else {
        result = [];
      }
    } else {
      result = targetProducts;
    }

    if (alertFilter) {
      result = result.filter((p) =>
        matchesInventoryAlert(p, alertFilter, {
          defaultMinStock,
          noDescriptionIds,
          compiledKits: compiledAlertKits,
        })
      );
      if (alertFilter === 'no_image_with_cost' && !searchQuery) {
        result = [...result].sort(compareNoImageWithCost);
      }
    }

    if (categoryFilter !== 'all') {
      result = result.filter((p) => p.category_id === categoryFilter);
    }

    if (brandFilter !== 'all') {
      result = result.filter((p) => p.brand_id === brandFilter);
    }

    if (stockFilter === 'zero_stock') {
      result = result.filter((p) => (p.stock ?? 0) <= 0);
    } else if (stockFilter === 'in_stock') {
      result = result.filter((p) => (p.stock ?? 0) > 0);
    } else if (stockFilter === 'low_stock') {
      result = result.filter((p) => {
        const { min } = getEffectiveMinStock(p);
        return min > 0 && (p.stock ?? 0) <= min;
      });
    }

    if (webStatusFilter === 'visible') {
      result = result.filter((p) => p.is_active !== false);
    } else if (webStatusFilter === 'hidden') {
      result = result.filter((p) => p.is_active === false);
    }

    if (wholesaleFilter === 'wholesale') {
      result = result.filter((p) => p.is_wholesale === true);
    } else if (wholesaleFilter === 'non_wholesale') {
      result = result.filter((p) => !p.is_wholesale);
    }

    if (priceFilter === 'zero_price') {
      result = result.filter((p) => (p.price_usd ?? 0) <= 0);
    } else if (priceFilter === 'with_price') {
      result = result.filter((p) => (p.price_usd ?? 0) > 0);
    }

    if (imageFilter === 'with_image') {
      result = result.filter((p) => !!p.image_url || (p.image_urls && p.image_urls.length > 0));
    } else if (imageFilter === 'without_image') {
      result = result.filter((p) => !p.image_url && (!p.image_urls || p.image_urls.length === 0));
    }

    if (recentsOnly) {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      result = result.filter((p) => p.created_at && p.created_at >= oneDayAgo);
      result.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    }

    return result;
  }, [targetProducts, indexedProducts, getFuseInstance, searchQuery, categoryFilter, brandFilter, stockFilter, webStatusFilter, wholesaleFilter, priceFilter, imageFilter, alertFilter, recentsOnly, getEffectiveMinStock, defaultMinStock, noDescriptionIds, compiledAlertKits]);

  const defaultSortedProducts = useMemo(() => {
    const sorted = [...targetProducts];
    sorted.sort((a, b) => {
      const dateA = a.updated_at || a.created_at || '';
      const dateB = b.updated_at || b.created_at || '';
      return dateB > dateA ? 1 : dateB < dateA ? -1 : 0;
    });
    return sorted;
  }, [targetProducts]);

  const [isMobile, setIsMobile] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = (matches: boolean) => {
      setIsMobile(matches);
      setDisplayLimit(matches ? 35 : 100);
    };
    update(mq.matches);
    const listener = (e: MediaQueryListEvent) => update(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    setDisplayLimit(isMobile ? 35 : 100);
  }, [isMobile, searchQuery, categoryFilter, brandFilter, stockFilter, webStatusFilter, wholesaleFilter, priceFilter, imageFilter, alertFilter, recentsOnly, minStockSubFilter]);

  // Limit displayed products in batches (35 mobile / 100 desktop) both unfiltered and filtered for instant DOM rendering
  const displayProducts = useMemo(() => {
    const source = isFiltering ? filteredProducts : defaultSortedProducts;
    return source.slice(0, displayLimit);
  }, [filteredProducts, defaultSortedProducts, displayLimit, isFiltering]);

  const hasMore = displayLimit < filteredProducts.length;
  const remainingCount = filteredProducts.length - displayLimit;

  // Infinite scroll observer for Mobile
  useEffect(() => {
    if (!isMobile || !hasMore) return;
    const node = loadMoreRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setDisplayLimit((prev) => prev + 35);
        }
      },
      { rootMargin: '320px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isMobile, hasMore, displayProducts.length]);

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0) return;
    const confirmed = window.confirm(`¿Estás seguro de eliminar ${selectedIds.size} producto${selectedIds.size > 1 ? 's' : ''}? Esta acción no se puede deshacer.`);
    if (!confirmed) return;
    setIsDeleting(true);
    try {
      await bulkDelete.mutateAsync(Array.from(selectedIds));
      toast.success(`${selectedIds.size} producto${selectedIds.size > 1 ? 's' : ''} eliminado${selectedIds.size > 1 ? 's' : ''}`);
      setSelectedIds(new Set());
      setLastSelectedId(null);
    } catch (err: any) {
      toast.error(`Error al eliminar: ${err.message}`);
    } finally {
      setIsDeleting(false);
    }
  }, [selectedIds, bulkDelete]);
  
  const getStockReportContext = useCallback(() => {
    let reportProducts: Product[];
    let titleParts: string[] = [];

    if (selectedIds.size > 0) {
      reportProducts = filteredProducts.filter((p) => selectedIds.has(p.id));
      titleParts.push(`${selectedIds.size} Seleccionados`);
    } else {
      reportProducts = filteredProducts;
      if (minStockSubFilter === 'out_of_stock') {
        titleParts.push('Solo Agotados (Stock 0)');
      } else if (minStockSubFilter === 'low_stock') {
        titleParts.push('Bajo Mínimo');
      } else if (minStockSubFilter === 'all_configured') {
        titleParts.push('Todos con Mínimo');
      } else {
        titleParts.push('Todos en Alerta');
      }
    }

    if (brandFilter !== 'all') {
      const b = brands.find((brand) => brand.id === brandFilter);
      if (b) titleParts.push(`Marca: ${b.name}`);
    }

    if (categoryFilter !== 'all') {
      const c = categories.find((cat) => cat.id === categoryFilter);
      if (c) titleParts.push(`Cat: ${c.name}`);
    }

    if (searchQuery.trim()) {
      titleParts.push(`Búsqueda: "${searchQuery.trim()}"`);
    }

    return {
      products: reportProducts,
      filterTitle: titleParts.join(' | ') || 'Todos en Alerta',
    };
  }, [selectedIds, filteredProducts, minStockSubFilter, brandFilter, brands, categoryFilter, categories, searchQuery]);

  const handleGeneratePhysicalAuditReport = async () => {
    const { products: target, filterTitle } = getStockReportContext();
    if (target.length === 0) {
      toast.warning('No hay productos para generar el reporte con los filtros actuales.');
      return;
    }
    setIsGeneratingReport(true);
    try {
      const { generatePhysicalAuditReportPDF } = await import('@/lib/generate-stock-reports-pdf');
      await generatePhysicalAuditReportPDF({
        products: target,
        filterTitle,
        getEffectiveMinStock,
      });
      toast.success(`Reporte de conteo físico descargado (${target.length} repuestos)`);
    } catch (err: any) {
      toast.error('Error al generar el reporte PDF: ' + err.message);
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: 'select',
        header: ({ table }) => {
          const currentRows = table.getRowModel().rows;
          const currentIds = currentRows.map(r => r.original.id);
          const allSelected = currentIds.length > 0 && currentIds.every(id => selectedIds.has(id));
          return (
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => {
                setSelectedIds(prev => {
                  const next = new Set(prev);
                  if (allSelected) {
                    currentIds.forEach(id => next.delete(id));
                    setLastSelectedId(null);
                  } else {
                    currentIds.forEach(id => next.add(id));
                    setLastSelectedId(currentIds.length > 0 ? currentIds[0] : null);
                  }
                  return next;
                });
              }}
              className="w-4 h-4 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
            />
          );
        },
        size: 36,
        cell: ({ row, table }) => (
          <input
            type="checkbox"
            checked={selectedIds.has(row.original.id)}
            onChange={() => {}}
            onClick={(e) => {
              e.stopPropagation();
              const isMulti = e.ctrlKey || e.shiftKey || e.metaKey;
              const currentRows = table.getRowModel().rows;
              const currentIds = currentRows.map(r => r.original.id);
              
              setSelectedIds(prev => {
                const next = new Set(prev);
                if (isMulti && lastSelectedId) {
                  const lastIndex = currentIds.indexOf(lastSelectedId);
                  const currentIndex = currentRows.findIndex(r => r.original.id === row.original.id);
                  if (lastIndex !== -1 && currentIndex !== -1 && lastIndex !== currentIndex) {
                    const start = Math.min(lastIndex, currentIndex);
                    const end = Math.max(lastIndex, currentIndex);
                    for (let idx = start; idx <= end; idx++) {
                      next.add(currentIds[idx]);
                    }
                    setLastSelectedId(row.original.id);
                    return next;
                  }
                }

                if (next.has(row.original.id)) {
                  next.delete(row.original.id);
                } else {
                  next.add(row.original.id);
                }
                setLastSelectedId(row.original.id);
                return next;
              });
            }}
            className="w-4 h-4 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
          />
        ),
      }),
      columnHelper.display({
        id: 'image',
        header: 'IMG',
        size: isMiscellaneous ? 100 : 70,
        cell: ({ row }) => {
          const hasImage = row.original.image_url || (row.original.image_urls && row.original.image_urls.length > 0);
          return (
            <div 
              className={`${isMiscellaneous ? 'w-20 h-20 min-w-[80px] min-h-[80px]' : 'w-full aspect-square'} rounded-lg bg-slate-100 flex items-center justify-center overflow-hidden border border-slate-200 transition-colors ${hasImage ? 'cursor-pointer hover:border-emerald-500' : ''}`}
              onClick={(e) => {
                if (hasImage) {
                  e.stopPropagation();
                  setGalleryProduct(row.original);
                }
              }}
            >
              {row.original.image_url ? (
                <img src={row.original.image_url} alt={row.original.name} loading="lazy" decoding="async" className="w-full h-full object-contain p-1" />
              ) : (
                <ImageIcon className={isMiscellaneous ? "w-7 h-7 text-slate-400" : "w-4 h-4 text-slate-400"} />
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('code', {
        header: 'SKU',
        size: isMiscellaneous ? 95 : 80,
        cell: (info) => (
          <span 
            className="font-mono text-[11px] text-slate-500 leading-tight block cursor-copy hover:text-blue-600 hover:font-bold transition-all"
            title="Clic para copiar SKU"
            onClick={(e) => {
              e.stopPropagation();
              navigator.clipboard.writeText(info.getValue());
              toast.success(`SKU copiado: ${info.getValue()}`);
            }}
          >
            {info.getValue().split('-').map((part, i) => (
              <span key={i}>
                {part}
                {i < info.getValue().split('-').length - 1 && <>{'-'}<br /></>}
              </span>
            ))}
          </span>
        ),
      }),
      columnHelper.accessor('name', {
        header: ({ column }) => (
          <button className="flex items-center gap-1 hover:text-slate-900 transition-colors" onClick={() => column.toggleSorting()}>
            DESCRIPCIÓN / APLICACIÓN
            <ArrowUpDown className="w-3 h-3" />
          </button>
        ),
        size: isMiscellaneous ? 340 : 280,
        cell: ({ row }) => (
          <div>
            <p className={`font-semibold text-slate-900 leading-snug ${isMiscellaneous ? 'text-[14px]' : 'text-[13px]'}`}>{row.original.name}</p>
            {row.original.is_active === false ? (
              <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                <EyeOff className="w-3 h-3" /> WEB: OCULTO
              </span>
            ) : null}
            {row.original.is_wholesale ? (
              <span className="inline-flex items-center gap-1 mt-1.5 ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                <Store className="w-3 h-3" /> MAYORISTA
              </span>
            ) : null}
          </div>
        ),
      }),
      columnHelper.display({
        id: 'brand',
        header: 'MARCA',
        size: isMiscellaneous ? 100 : 80,
        cell: ({ row }) => {
          const brand = row.original.brands;
          if (!brand?.name) return <span className="text-slate-300">—</span>;
          return brand.logo_url ? (
            <img 
              src={brand.logo_url} 
              alt={brand.name} 
              loading="lazy"
              decoding="async"
              className={`${isMiscellaneous ? 'h-7 max-w-[85px]' : 'h-5 max-w-[70px]'} object-contain`} 
              title={brand.name}
              onError={(e) => {
                const el = e.currentTarget;
                el.style.display = 'none';
                el.parentElement!.innerHTML = `<span class="text-[9px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded uppercase tracking-wider">${brand.name}</span>`;
              }}
            />
          ) : (
            <span className="text-[9px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded uppercase tracking-wider">
              {brand.name}
            </span>
          );
        },
      }),
      columnHelper.accessor('stock', {
        header: ({ column }) => (
          <button className="flex items-center gap-1 hover:text-slate-900 transition-colors" onClick={() => column.toggleSorting()}>
            CANT
            <ArrowUpDown className="w-3 h-3" />
          </button>
        ),
        size: 75,
        cell: (info) => {
          const val = info.getValue() ?? 0;
          const { min: minStock, isGlobal } = getEffectiveMinStock(info.row.original);
          const isLow = minStock > 0 && val <= minStock;
          const isOut = val <= 0;

          return (
            <div className="flex flex-col items-center">
              <span className={`text-[13px] font-bold ${isOut ? 'text-red-600' : isLow ? 'text-amber-600 font-extrabold' : 'text-slate-900'}`}>
                {val}
              </span>
              {minStock > 0 && (
                <span 
                  className={`text-[9px] font-medium leading-tight mt-0.5 px-1 py-0.5 rounded ${
                    isOut 
                      ? 'bg-red-50 text-red-600 font-semibold' 
                      : isLow 
                      ? 'bg-amber-100 text-amber-800 font-bold border border-amber-300' 
                      : isGlobal
                      ? 'text-indigo-600 bg-indigo-50 border border-indigo-200'
                      : 'text-slate-400 bg-slate-100'
                  }`}
                  title={isGlobal ? `Stock mínimo por defecto global: ${minStock}` : `Stock mínimo individual: ${minStock}`}
                >
                  Mín: {minStock}{isGlobal ? ' (G)' : ''}
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('cost', {
        header: 'COSTO',
        size: 75,
        cell: (info) => <span className="text-[13px] text-slate-500 font-medium">{formatUSD(info.getValue())}</span>,
      }),
      columnHelper.accessor('price_usd', {
        header: ({ column }) => (
          <button className="flex items-center gap-1 hover:text-slate-900 transition-colors" onClick={() => column.toggleSorting()}>
            PRECIO USD
            <ArrowUpDown className="w-3 h-3" />
          </button>
        ),
        size: 85,
        cell: (info) => <span className="text-[13px] font-bold text-slate-900">{formatUSD(info.getValue())}</span>,
      }),
      columnHelper.display({
        id: 'price_usd_bcv',
        header: () => (
          <span className="text-center block">
            PRECIO USD<br />(BCV)
          </span>
        ),
        size: 90,
        cell: ({ row }) => {
          const priceUsdBcv = calculateBcvPrice(row.original.price_usd, bcvMultiplier, row.original.categories?.name || row.original.name);
          return (
            <span className="text-[13px] text-slate-900 font-bold text-center block">
              {formatUSD(priceUsdBcv)}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: 'price_bs',
        header: () => (
          <span className="text-right block">
            PRECIO<br />BS
          </span>
        ),
        size: 100,
        cell: ({ row }) => {
          const priceUsdBcv = calculateBcvPrice(row.original.price_usd, bcvMultiplier, row.original.categories?.name || row.original.name);
          const priceBs = priceUsdBcv * bcvRate;
          return (
            <div className="text-right">
              <span className="text-[10px] text-slate-900 font-bold">Bs</span><br/>
              <span className="text-[13px] font-bold text-slate-900">
                {priceBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'ACCIÓN',
        size: 80,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <button
              className={`w-7 h-7 rounded flex items-center justify-center transition-all ${
                row.original.is_active === false
                  ? 'text-amber-600 bg-amber-100 hover:bg-amber-200 border border-amber-300'
                  : 'text-slate-400 bg-slate-100 hover:text-blue-600 hover:bg-blue-50'
              }`}
              title={row.original.is_active === false ? 'Pausado de la página web. Clic para activar y mostrar en la web' : 'Visible en la página web. Clic para ocultar/desactivar en la web'}
              onClick={async (e) => {
                e.stopPropagation();
                const p = row.original;
                const newStatus = !(p.is_active !== false);
                try {
                  await updateProduct.mutateAsync({ id: p.id, is_active: newStatus });
                  toast.success(newStatus ? 'Repuesto activado y visible en la página web' : 'Repuesto oculto de la página web');
                } catch (err: any) {
                  toast.error('Error al cambiar estado web', { description: err.message });
                }
              }}
            >
              {row.original.is_active === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <button
              className="w-7 h-7 rounded bg-slate-100 flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-all cursor-pointer"
              title="Ver Historial de Precios"
              onClick={(e) => {
                e.stopPropagation();
                setProductForHistory(row.original);
                setIsHistoryOpen(true);
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              className="w-7 h-7 rounded bg-slate-800 flex items-center justify-center text-white hover:bg-slate-700 transition-all active:scale-95 cursor-pointer"
              title="Añadir al Carrito"
              onClick={(e) => {
                e.stopPropagation();
                const p = row.original;
                addItem({
                  product_id: p.id,
                  product_name: p.name,
                  product_code: p.code,
                  quantity: 1,
                  unit_price_usd: p.price_usd,
                  image_url: p.image_url,
                  brand_name: p.brands?.name,
                  brand_logo_url: p.brands?.logo_url,
                  stock: p.stock,
                });
              }}
            >
              <PlusCircle className="w-3.5 h-3.5 text-white" />
            </button>
          </div>
        ),
      }),
    ],
    [bcvRate, bcvMultiplier, addItem, selectedIds, lastSelectedId, isMiscellaneous]
  );

  const table = useReactTable({
    data: displayProducts,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // Group categories by section
  const categoryGroups = useMemo(() => {
    const relevantCategories = isMiscellaneous
      ? categories.filter((c) => miscCategoryIds.includes(c.id))
      : categories;
    const groups: Record<string, typeof categories> = {};
    relevantCategories.forEach((c) => {
      const section = c.section || 'General';
      if (!groups[section]) groups[section] = [];
      groups[section].push(c);
    });
    return groups;
  }, [categories, isMiscellaneous, miscCategoryIds]);

  const handleEditProduct = (product: Product) => {
    setSelectedProduct(product);
    setIsDialogOpen(true);
  };

  const handleAddProduct = () => {
    setSelectedProduct(null);
    setIsDialogOpen(true);
  };

  const handleStartInlineEdit = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    setEditingPriceId(product.id);
    setEditCost(product.cost.toString());
    setEditPrice(product.price_usd.toString());
  };

  const handleSaveInlineEdit = async (e: React.MouseEvent, productId: string) => {
    e.stopPropagation();
    const newCost = parseFloat(editCost);
    const newPrice = parseFloat(editPrice);
    
    if (isNaN(newCost) || isNaN(newPrice) || newCost < 0 || newPrice < 0) {
      toast.error('Por favor ingresa valores válidos.');
      return;
    }

    try {
      await updateProduct.mutateAsync({
        id: productId,
        cost: newCost,
        price_usd: newPrice
      });
      toast.success('Precios actualizados');
      setEditingPriceId(null);
    } catch (error: any) {
      toast.error('Error al actualizar precios', { description: error.message });
    }
  };

  const handleCancelInlineEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingPriceId(null);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex items-center gap-3 text-slate-400">
          <div className="w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm">Cargando inventario...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white rounded-lg border border-slate-200 shadow-sm min-w-0 overflow-hidden">
      {/* Title Bar (+ unified desktop search/filters for Inventario & Misceláneos) */}
      <div className="flex flex-wrap items-center justify-between gap-2 md:gap-3 p-3 md:px-4 md:py-2.5 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <h2 className="text-[15px] md:text-[17px] font-bold text-slate-900 flex items-center gap-2 truncate">
            {isMinStockAlert ? (
              <>
                <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
                <span>Alerta Stock Mínimo</span>
              </>
            ) : isMiscellaneous ? (
              categoryFilter !== 'all'
                ? categories.find((c) => c.id === categoryFilter)?.name || 'Misceláneos'
                : 'Misceláneos'
            ) : (
              categoryFilter !== 'all'
                ? categories.find((c) => c.id === categoryFilter)?.name || 'Lista de Repuestos'
                : 'Catálogo de Repuestos'
            )}
          </h2>
          <Badge
            variant="secondary"
            className={`${
              isMinStockAlert
                ? 'bg-rose-100 text-rose-800'
                : 'bg-slate-100 text-slate-700'
            } hover:bg-slate-100 font-mono tabular-nums text-[10px] font-bold uppercase tracking-widest border-none px-2.5 py-1 rounded-sm hidden sm:inline-flex items-center shrink-0`}
          >
            {filteredProducts.length.toLocaleString()} ÍTEMS
          </Badge>
        </div>

        {/* Unified Desktop Search & Filter Controls (Inventario & Misceláneos) */}
        {!isMinStockAlert && (
          <div className="hidden md:flex items-center gap-2 flex-1 min-w-[280px] max-w-[660px] justify-center">
            <ProductSearchInput
              committedValue={searchQuery}
              onCommit={commitSearch}
              submitOnEnterOnly={true}
              variant="desktop"
            />

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className={`relative flex items-center gap-1.5 h-9 px-3 rounded-sm border text-[12.5px] font-medium transition-all shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                showFilters || hasDrawerFilters
                  ? 'bg-slate-100 border-slate-300 text-slate-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filtros</span>
              {hasDrawerFilters && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setRecentsOnly(!recentsOnly)}
              className={`flex items-center gap-1.5 h-9 px-2.5 rounded-sm border text-[12.5px] font-medium transition-all shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                recentsOnly
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Últimos Subidos</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {isMinStockAlert && (
            <>
              <Button
                onClick={handleGeneratePhysicalAuditReport}
                disabled={isGeneratingReport}
                variant="outline"
                className="gap-2 h-[36px] text-[13px] px-3 md:px-4 rounded-sm border-slate-300 text-slate-700 bg-white hover:bg-slate-50 font-semibold shadow-xs"
                title="Generar reporte PDF para verificar y contar el stock físico en el almacén"
              >
                {isGeneratingReport ? (
                  <Loader2 className="w-4 h-4 text-slate-600 animate-spin" />
                ) : (
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                )}
                <span>Generar Reporte</span>
                {selectedIds.size > 0 && (
                  <span className="text-[10px] font-mono tabular-nums bg-slate-100 text-slate-700 font-bold px-1.5 py-0.5 rounded-full border border-slate-200">
                    {selectedIds.size}
                  </span>
                )}
              </Button>

              <Button 
                onClick={() => setIsBulkMinStockOpen(true)} 
                variant="outline" 
                className="gap-2 h-[36px] text-[13px] px-3 md:px-4 rounded-sm border-rose-200 text-rose-700 bg-rose-50/60 hover:bg-rose-100 font-semibold shadow-xs"
              >
                <SlidersHorizontal className="w-4 h-4 text-rose-600" />
                Configurar Mínimos
              </Button>
            </>
          )}
          <Button onClick={handleAddProduct} className="bg-emerald-500 hover:bg-emerald-600 text-white gap-1.5 h-9 text-[12.5px] px-3 rounded-sm hidden md:flex cursor-pointer shrink-0">
            <PlusCircle className="w-4 h-4 text-white" />
            <span>Añadir Producto</span>
          </Button>
        </div>
      </div>

      {/* KPI Stats Bar for Min Stock Alert */}
      {isMinStockAlert && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 md:p-4 bg-slate-50/70 border-b border-slate-200">
          <button
            onClick={() => setMinStockSubFilter('all_alert')}
            className={`p-3 rounded-xl border text-left transition-all ${
              minStockSubFilter === 'all_alert'
                ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-400/20'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total en Alerta</span>
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-rose-600">{alertStats.inAlertCount}</span>
              <span className="text-[11px] text-slate-400">repuestos</span>
            </div>
          </button>

          <button
            onClick={() => setMinStockSubFilter('out_of_stock')}
            className={`p-3 rounded-xl border text-left transition-all ${
              minStockSubFilter === 'out_of_stock'
                ? 'bg-red-50 border-red-300 ring-2 ring-red-400/20'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Agotados (0)</span>
              <PackageX className="w-4 h-4 text-red-500" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-red-700">{alertStats.outOfStockCount}</span>
              <span className="text-[11px] text-slate-400">sin existencia</span>
            </div>
          </button>

          <button
            onClick={() => setMinStockSubFilter('low_stock')}
            className={`p-3 rounded-xl border text-left transition-all ${
              minStockSubFilter === 'low_stock'
                ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-400/20'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Bajo Mínimo</span>
              <PackageMinus className="w-4 h-4 text-amber-500" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-amber-600">{alertStats.lowStockCount}</span>
              <span className="text-[11px] text-slate-400">&gt;0 y ≤mín</span>
            </div>
          </button>

          <button
            onClick={() => setMinStockSubFilter('all_configured')}
            className={`p-3 rounded-xl border text-left transition-all ${
              minStockSubFilter === 'all_configured'
                ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-400/20'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Configurados</span>
              <Bell className="w-4 h-4 text-slate-400" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-700">{alertStats.configuredCount}</span>
              <span className="text-[11px] text-slate-400">con regla</span>
            </div>
          </button>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center justify-between px-4 py-2.5 bg-red-50 border-b border-red-200 animate-in slide-in-from-top-1">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-red-500" />
            <span className="text-[13px] font-bold text-red-700">
              {selectedIds.size} producto{selectedIds.size > 1 ? 's' : ''} seleccionado{selectedIds.size > 1 ? 's' : ''}
            </span>
            <button
              onClick={() => {
                setSelectedIds(new Set());
                setLastSelectedId(null);
              }}
              className="text-[11px] text-red-500 hover:text-red-700 underline ml-1"
            >
              Deseleccionar
            </button>
          </div>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleBulkDelete}
            disabled={isDeleting}
            className="gap-1.5 h-8 text-[12px] bg-red-500 hover:bg-red-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-white" />
            {isDeleting ? 'Eliminando...' : `Eliminar ${selectedIds.size}`}
          </Button>
        </div>
      )}

      {/* Search & Filters — Always visible on Alerta Stock and mobile; merged into Title Bar on desktop Inventario/Misceláneos */}
      <div
        className={`${
          isMinStockAlert ? 'flex' : 'flex md:hidden'
        } flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 md:p-4 border-b border-slate-200 bg-white min-w-0 sticky top-0 md:static z-20`}
      >
        <div className="flex items-center gap-2 md:gap-3 flex-1 min-w-0">
            <ProductSearchInput
              committedValue={searchQuery}
              onCommit={commitSearch}
              submitOnEnterOnly={!isMobile}
              variant="responsive"
            />
            <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 h-[36px] px-3 rounded border text-[13px] font-medium transition-all shrink-0 cursor-pointer ${
                showFilters
                ? 'bg-slate-100 border-slate-300 text-slate-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filtros</span>
            </button>
            <button
              onClick={() => setRecentsOnly(!recentsOnly)}
              className={`hidden sm:flex items-center gap-1.5 h-[36px] px-3 rounded border text-[13px] font-medium transition-all shrink-0 cursor-pointer ${
                recentsOnly
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Últimos Subidos
            </button>
        </div>
        <span className="text-[12px] md:text-[13px] text-slate-500 font-medium">
          {filteredProducts.length.toLocaleString()} resultados{searchQuery && <span className="text-emerald-600 font-semibold ml-1">· &quot;{searchQuery}&quot;</span>}
        </span>
      </div>

      {/* Active Notification Alert Filter Chip */}
      {alertFilter && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 md:px-4 py-2 border-b text-[12px] ${INVENTORY_ALERT_BANNER_CLASSES[alertFilter]}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {(alertFilter === 'suggested_not_selected' && isFetchingAlertKits) ||
            (alertFilter === 'no_description' && isFetchingNoDesc) ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Filter className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="font-medium shrink-0">Filtro de notificación:</span>
            <span className="font-bold truncate">{INVENTORY_ALERT_LABELS[alertFilter]}</span>
            <span className="font-mono tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded-sm bg-white/75 border border-current/20 shrink-0">
              {filteredProducts.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAlertFilter(null)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-white/80 hover:bg-white border border-current/20 text-[11px] font-semibold transition-colors active:scale-95 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-3 h-3" />
            <span>Quitar filtro</span>
          </button>
        </div>
      )}

      {/* Filter Bar */}
      {showFilters && (
        <div className="flex flex-wrap items-center gap-3 p-3 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Categoría:</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todas</option>
              {Object.entries(categoryGroups).map(([section, cats]) => (
                <optgroup key={section} label={section}>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Marca:</span>
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todas</option>
              {brands.map((b: any) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Existencia:</span>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todas</option>
              <option value="in_stock">Con Stock (&gt; 0)</option>
              <option value="low_stock">⚠️ Bajo Stock Mínimo</option>
              <option value="zero_stock">Existencia 0 (Sin Stock)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Estado Web:</span>
            <select
              value={webStatusFilter}
              onChange={(e) => setWebStatusFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todos</option>
              <option value="visible">Visibles en Web</option>
              <option value="hidden">Ocultos en Web</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Mayorista:</span>
            <select
              value={wholesaleFilter}
              onChange={(e) => setWholesaleFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todos</option>
              <option value="wholesale">Solo Mayorista</option>
              <option value="non_wholesale">Solo Detal</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Precio:</span>
            <select
              value={priceFilter}
              onChange={(e) => setPriceFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todos</option>
              <option value="with_price">Con Precio ($ &gt; 0)</option>
              <option value="zero_price">Sin Precio ($0.00)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-slate-600 font-medium">Foto:</span>
            <select
              value={imageFilter}
              onChange={(e) => setImageFilter(e.target.value)}
              className="h-8 px-2 text-[12px] rounded-md bg-white border border-slate-200 text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
            >
              <option value="all">Todas</option>
              <option value="with_image">Con Imagen</option>
              <option value="without_image">Sin Imagen</option>
            </select>
          </div>

          <button
            onClick={() => {
              setCategoryFilter('all');
              setBrandFilter('all');
              setStockFilter('all');
              setWebStatusFilter('all');
              setWholesaleFilter('all');
              setPriceFilter('all');
              setImageFilter('all');
              setAlertFilter(null);
              setSearchQuery('');
              setRecentsOnly(false);
            }}
            className="text-[12px] text-slate-500 hover:text-slate-900 transition-colors ml-auto font-medium"
          >
            Limpiar filtros
          </button>
        </div>
      )}

      {/* Table for Desktop / Card List for Mobile (unmounted when inactive to avoid 300+ hidden Lottie instances on mobile) */}
      <div className="flex-1 overflow-auto min-w-0">
        {!isMobile ? (
          <table className={`w-full text-sm hidden md:table ${isMiscellaneous ? 'min-w-[960px]' : 'min-w-[880px]'}`}>
            <thead className="bg-slate-50 sticky top-0 z-10">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className="px-4 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider border-b border-slate-200 align-bottom"
                      style={{ width: header.getSize() }}
                    >
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="bg-white">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer group"
                  onClick={() => handleEditProduct(row.original)}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className={isMiscellaneous ? "px-4 py-4 align-middle" : "px-4 py-3"}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          /* Mobile Card View — Optimized for quick quoting & high scroll performance */
          <div className="md:hidden flex flex-col gap-2 p-2.5 pb-[140px] bg-slate-50/50">
            {displayProducts.map((p) => {
              const hasImage = p.image_url || (p.image_urls && p.image_urls.length > 0);
              const stockVal = p.stock ?? 0;
              const priceUsdBcv = calculateBcvPrice(p.price_usd, bcvMultiplier, p.categories?.name || p.name);
              const priceBs = priceUsdBcv * bcvRate;
              const inCartQty = cartQtyByProductId.get(p.id) ?? 0;

              return (
                <div
                  key={p.id}
                  style={{ contentVisibility: 'auto', containIntrinsicSize: '0 78px' }}
                  className={`rounded-md border shadow-sm overflow-hidden flex items-center gap-2.5 p-2.5 transition-colors ${
                    inCartQty > 0
                      ? 'bg-emerald-50/40 border-emerald-400'
                      : 'bg-white border-slate-200 active:bg-slate-50'
                  }`}
                >
                  {/* Image */}
                  <div
                    className="w-[52px] h-[52px] rounded-md bg-slate-100 flex items-center justify-center overflow-hidden border border-slate-200 shrink-0"
                    onClick={(e) => {
                      if (hasImage) {
                        e.stopPropagation();
                        setGalleryProduct(p);
                      }
                    }}
                  >
                    {p.image_url ? (
                      <img
                        src={p.image_url}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-slate-300" />
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0" onClick={() => handleEditProduct(p)}>
                    <p className="font-bold text-[13px] text-slate-900 leading-tight line-clamp-2">
                      {p.name}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className="font-mono tabular-nums text-[9px] text-slate-400 uppercase tracking-wide"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigator.clipboard.writeText(p.code);
                          toast.success('SKU copiado');
                        }}
                      >
                        {p.code}
                      </span>
                      <span className={`text-[9px] font-bold font-mono tabular-nums px-1 py-0.5 rounded ${
                        stockVal > 5 ? 'bg-emerald-50 text-emerald-700' : stockVal > 0 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-600'
                      }`}>
                        {stockVal > 0 ? stockVal : 'Agotado'}
                      </span>
                      {p.brands?.logo_url ? (
                        <img
                          src={p.brands.logo_url}
                          alt={p.brands.name}
                          loading="lazy"
                          decoding="async"
                          className="h-3 max-w-[36px] object-contain"
                        />
                      ) : p.brands?.name ? (
                        <span className="text-[8px] font-bold text-slate-400 uppercase truncate max-w-[50px]">
                          {p.brands.name}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Price + Add Button */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="text-[14px] font-black font-mono tabular-nums text-slate-900 leading-none">
                        {formatUSD(p.price_usd)}
                      </p>
                      <p className="text-[10px] font-bold font-mono tabular-nums text-emerald-600 leading-tight mt-0.5">
                        {formatUSD(priceUsdBcv)} BCV
                      </p>
                      <p className="text-[9.5px] font-semibold font-mono tabular-nums text-slate-500 leading-tight">
                        Bs {priceBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </div>
                    {inCartQty > 0 ? (
                      <div
                        className="flex items-center border border-emerald-400 bg-white rounded-md overflow-hidden shadow-sm shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => updateQuantity(p.id, inCartQty - 1)}
                          className="w-8 h-10 flex items-center justify-center text-emerald-700 active:bg-emerald-100 cursor-pointer"
                          title="Disminuir cantidad"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-[24px] text-center text-[12.5px] font-bold font-mono tabular-nums text-emerald-900">
                          {inCartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(p.id, inCartQty + 1)}
                          className="w-8 h-10 flex items-center justify-center text-emerald-700 active:bg-emerald-100 cursor-pointer"
                          title="Aumentar cantidad"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          addItem({
                            product_id: p.id,
                            product_name: p.name,
                            product_code: p.code,
                            quantity: 1,
                            unit_price_usd: p.price_usd,
                            image_url: p.image_url,
                            brand_name: p.brands?.name,
                            brand_logo_url: p.brands?.logo_url,
                            stock: p.stock,
                          });
                          toast.success('Agregado', { duration: 1500 });
                        }}
                        className="w-10 h-10 rounded-md bg-slate-900 flex items-center justify-center text-white hover:bg-slate-800 transition-all active:scale-90 active:bg-emerald-600 cursor-pointer shrink-0 shadow-sm"
                        title="Agregar a cotización"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Load more button & Infinite Scroll Sentinel */}
        {hasMore && (
          <div ref={loadMoreRef} className="flex flex-wrap items-center justify-center gap-2 py-4 bg-white border-t border-slate-100 pb-[140px] md:pb-4">
            <button
              onClick={() => setDisplayLimit((prev) => prev + (isMobile ? 35 : 100))}
              className="px-5 py-2 text-[13px] font-medium font-mono tabular-nums text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
            >
              Cargar {Math.min(remainingCount, isMobile ? 35 : 100)} más de {remainingCount} restantes
            </button>
            <button
              onClick={() => setDisplayLimit(filteredProducts.length)}
              className="hidden md:inline-flex px-4 py-2 text-[13px] font-medium font-mono tabular-nums text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Ver todos ({filteredProducts.length})
            </button>
          </div>
        )}

        {displayProducts.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400 bg-white">
            {isMinStockAlert ? (
              <>
                <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mb-3 border border-emerald-100">
                  <Check className="w-7 h-7" />
                </div>
                <p className="text-base font-bold text-slate-800">¡Sin alertas pendientes!</p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm text-center">
                  Ningún repuesto configurado ha alcanzado o está por debajo de su stock mínimo en este momento.
                </p>
              </>
            ) : (
              <>
                <Search className="w-10 h-10 mb-3 opacity-20" />
                <p className="text-sm text-slate-600">No se encontraron productos</p>
                <p className="text-[12px]">Intenta con otro término de búsqueda</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Product Edit Dialog */}
      {isDialogOpen && (
        <ProductFormDialog 
          open={isDialogOpen} 
          onOpenChange={setIsDialogOpen} 
          product={selectedProduct}
          defaultCategoryId={isMiscellaneous ? (miscCategoryIds[0] || 'd5ee462b-e3a2-4f6c-94f1-529ac9686fa6') : undefined}
        />
      )}

      {isHistoryOpen && (
        <ProductHistoryDialog
          open={isHistoryOpen}
          onOpenChange={setIsHistoryOpen}
          product={productForHistory}
        />
      )}

      {!!galleryProduct && (
        <ImageGalleryDialog
          open={!!galleryProduct}
          onOpenChange={(open) => !open && setGalleryProduct(null)}
          product={galleryProduct}
        />
      )}

      {isBulkMinStockOpen && (
        <BulkMinStockDialog
          open={isBulkMinStockOpen}
          onOpenChange={setIsBulkMinStockOpen}
        />
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { BottomActions } from "@/components/ui/BottomActions";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { ItemCustomizerModal } from "@/components/ui/ItemCustomizerModal";
import { Modal, ModalPanel } from "@/components/ui/Modal";
import { ProductCard } from "@/components/ui/ProductCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TopBar } from "@/components/ui/TopBar";
import { printRawBT } from "@/lib/printing/rawbt";
import { supabaseBrowser } from "@/lib/supabase/client";

type OrderType = "DINEIN" | "TAKEOUT" | "DELIVERY";
type Station = "PLANCHA" | "FREIDORA";

type CustomizationConfig =
  | { type: "none" }
  | { type: "sin_list"; options: string[] }
  | { type: "ingredient_pick"; required_count: number; options: string[] }
  | { type: "flavor_picker"; options: string[] };

type Product = {
  id: number;
  name: string;
  description?: string | null;
  price_cents: number;
  station: Station;
  is_available: boolean;
  image_url?: string | null;
  category?: { name?: string | null } | string | null;
  customization_config?: CustomizationConfig | null;
};

type CartItem = {
  cartItemId: string;
  productId: number;
  name: string;
  priceCents: number;
  station: Station;
  qty: number;
  notes: string;
  noIngredients: string[];
  withIngredients: string[];
  ingredientMode: "SIN" | "CON";
  isAlitas: boolean;
  isIngredientCustomized: boolean;
};

type IngredientCustomizationRule = {
  requiredCount: number;
};

const ALITAS_FLAVORS = [
  "Mango Habanero",
  "BBQ",
  "BBQ HOT",
  "Tamarindo HOT",
  "Lemon Pepper",
] as const;

const buildFlavorNote = (flavor: string) => `Sabor: ${flavor}`;

const INGREDIENT_OPTIONS = [
  "Milanesa",
  "Panela",
  "Jamón",
  "Tocino",
  "Pierna",
  "Chorizo",
  "Salchicha",
] as const;

const WITHOUT_INGREDIENT_OPTIONS = [
  "Lechuga",
  "Jitomate",
  "Zanahoria",
  "Cebolla",
  "Piña",
  "Aguacate",
  "Crema",
  "Mayonesa",
  "Jalapeños",
  "Catsup",
  "Mostaza",
  "BBQ",
  "Tocino",
  "Salchicha",
  "Jamón",
  "Panela",
  "Queso amarillo",
] as const;

const formatNotesFromWithout = (list: string[]): string => {
  if (list.length === 0) {
    return "";
  }

  const formatted = list.map((item) => item.toLowerCase());
  return `SIN: ${formatted.join(", ")}`;
};

const formatNotesFromWith = (list: string[]): string => {
  if (list.length === 0) {
    return "";
  }

  return `CON: ${list.join(", ")}`;
};

const normalizeCategoryName = (category: Product["category"]) =>
  (typeof category === "string" ? category : category?.name ?? "").trim();

const isHamburguesasCategory = (categoryName: string) =>
  categoryName.toLowerCase() === "hamburguesas";

const formatItemNotes = (item: CartItem): string => {
  const sinIngredients = sortIngredientsByOptionOrder(item.noIngredients);
  const withCandidates =
    item.withIngredients.length > 0
      ? sortIngredientsByOptionOrder(item.withIngredients)
      : item.ingredientMode === "CON"
        ? sortIngredientsByOptionOrder(item.noIngredients)
        : [];
  const sinSet = new Set(sinIngredients);
  const withIngredients = withCandidates.filter((ingredient) => !sinSet.has(ingredient));
  const notesParts = [formatNotesFromWithout(sinIngredients), formatNotesFromWith(withIngredients)]
    .filter((part) => part.length > 0);
  const ingredientNotes = notesParts.join(" | ");
  const currentNotes = item.notes.trim();

  if (!ingredientNotes) {
    return currentNotes;
  }

  return currentNotes ? `${currentNotes} | ${ingredientNotes}` : ingredientNotes;
};

const hasItemCustomization = (item: CartItem) =>
  item.notes.trim().length > 0 || item.noIngredients.length > 0;

const sortIngredientsByOptionOrder = (ingredients: string[], options: readonly string[] = WITHOUT_INGREDIENT_OPTIONS) => {
  const seen = new Set<string>();
  const selected = new Set(ingredients);

  return options.filter((option) => {
    if (!selected.has(option) || seen.has(option)) {
      return false;
    }
    seen.add(option);
    return true;
  });
};

const PRODUCT_CUSTOMIZATION_RULES: Record<string, IngredientCustomizationRule> = {
  "Torta Sencilla": { requiredCount: 1 },
  "Torta Combinada": { requiredCount: 2 },
  "Torta con 3 ingredientes": { requiredCount: 3 },
  "Torta con 4 ingredientes": { requiredCount: 4 },
};

const getIngredientCustomizationRule = (
  product: Product,
): IngredientCustomizationRule | null => {
  if (product.customization_config?.type === "ingredient_pick") {
    return { requiredCount: product.customization_config.required_count };
  }
  return PRODUCT_CUSTOMIZATION_RULES[product.name] ?? null;
};

const buildIngredientNote = (ingredients: string[], note: string) => {
  const base = `Ingredientes: ${ingredients.join(", ")}`;
  const trimmedNote = note.trim();
  return trimmedNote ? `${base} | Nota: ${trimmedNote}` : base;
};

const parseIngredientNote = (notes: string) => {
  const trimmed = notes.trim();
  const [ingredientsPart, notePart] = trimmed.split("| Nota:");

  const ingredients = ingredientsPart
    ?.replace(/^Ingredientes:\s*/u, "")
    .split(",")
    .map((ingredient) => ingredient.trim())
    .filter((ingredient) => ingredient.length > 0) ?? [];

  return {
    ingredients,
    note: notePart?.trim() ?? "",
  };
};

const isAlitasProduct = (product: Product) => {
  if (product.customization_config?.type === "flavor_picker") return true;

  const categoryName =
    typeof product.category === "string"
      ? product.category
      : product.category?.name ?? "";

  const normalizedCategory = categoryName.trim().toLowerCase();
  const normalizedName = product.name.trim().toLowerCase();

  if (normalizedCategory === "alitas") {
    return true;
  }

  return (
    normalizedName.startsWith("alitas") ||
    normalizedName.includes("alitas") ||
    normalizedName.includes("boneless")
  );
};

const stationLabels: Record<Station, string> = {
  PLANCHA: "Plancha",
  FREIDORA: "Freidora",
};

const typeLabels: Record<OrderType, string> = {
  DINEIN: "Comer aquí",
  TAKEOUT: "Para llevar",
  DELIVERY: "A domicilio",
};

const formatCurrency = (valueCents: number) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(valueCents / 100);

const SHIPPING_ORDER_TYPES: OrderType[] = ["TAKEOUT", "DELIVERY"];

const isShippingOrderType = (type: OrderType | null) =>
  type !== null && SHIPPING_ORDER_TYPES.includes(type);

const parseDeliveryFeeToCents = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  const normalized = trimmed.replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/u.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.round(parsed * 100);
};

const createCartItemId = () =>
  typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `line-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const topBarLinkBase =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const topBarPrimaryLink = `${topBarLinkBase} h-12 px-6 text-lg bg-cta text-on-primary shadow-sm hover:bg-cta-hover`;
const topBarSecondaryLink = `${topBarLinkBase} h-10 px-4 text-sm border border-cta/70 text-ink hover:bg-cta/15`;
const appMode = process.env.NEXT_PUBLIC_APP_MODE ?? "customer";
const isStaffMode = appMode === "staff";

export default function KioscoPage() {
  const [orderType, setOrderType] = useState<OrderType | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [orderNotes, setOrderNotes] = useState("");
  const [deliveryFeeInput, setDeliveryFeeInput] = useState("");
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isCartSheetOpen, setIsCartSheetOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [withoutModalState, setWithoutModalState] = useState<{
    cartItemId: string;
    selectedWithout: string[];
    selectedWith: string[];
    isHamburguesa: boolean;
    sinOptions: readonly string[];
  } | null>(null);
  const [alitasSelectorState, setAlitasSelectorState] = useState<{
    mode: "add" | "edit";
    product: Product | null;
    productName: string | null;
    cartItemId: string | null;
  }>({ mode: "add", product: null, productName: null, cartItemId: null });
  const [itemCustomizerState, setItemCustomizerState] = useState<{
    mode: "add" | "edit";
    product: Product | null;
    productName: string | null;
    cartItemId: string | null;
    requiredCount: number;
    selectedIngredients: string[];
    note: string;
  }>({
    mode: "add",
    product: null,
    productName: null,
    cartItemId: null,
    requiredCount: 0,
    selectedIngredients: [],
    note: "",
  });
  const [orderConfirmation, setOrderConfirmation] = useState<{
    orderNumber: number;
    orderId: string;
    items: CartItem[];
    type: OrderType;
    ticketText: string;
  } | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [hasCustomerSession, setHasCustomerSession] = useState(false);
  const [customerUsername, setCustomerUsername] = useState<string | null>(null);
  const [isDeliveryFormOpen, setIsDeliveryFormOpen] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState<{
    name: string;
    phone: string;
    street: string;
    neighborhood: string;
    references: string;
  } | null>(null);
  const [deliveryFormName, setDeliveryFormName] = useState("");
  const [deliveryFormPhone, setDeliveryFormPhone] = useState("");
  const [deliveryFormStreet, setDeliveryFormStreet] = useState("");
  const [deliveryFormNeighborhood, setDeliveryFormNeighborhood] = useState("");
  const [deliveryFormReferences, setDeliveryFormReferences] = useState("");
  const [deliveryFormError, setDeliveryFormError] = useState<string | null>(null);

  useEffect(() => {
    supabaseBrowser.auth.getSession().then(({ data: { session } }) => {
      setHasCustomerSession(Boolean(session));
      setCustomerUsername((session?.user?.user_metadata as { username?: string } | null)?.username ?? null);
    });
    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      setHasCustomerSession(Boolean(session));
      setCustomerUsername((session?.user?.user_metadata as { username?: string } | null)?.username ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  const loadProducts = useCallback(async (showLoading: boolean) => {
    try {
      if (showLoading) {
        setIsLoadingProducts(true);
      }

      const response = await fetch("/api/products", {
        cache: "no-store",
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload?.error ?? "No se pudieron cargar productos.");
      }

      setProducts(payload?.data ?? []);
      setProductsError(null);
    } catch (error) {
      setProductsError(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar productos.",
      );
    } finally {
      if (showLoading) {
        setIsLoadingProducts(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProducts(true);

    const refreshInterval = window.setInterval(() => {
      void loadProducts(false);
    }, 30_000);

    return () => {
      window.clearInterval(refreshInterval);
    };
  }, [loadProducts]);

  useEffect(() => {
    if (orderConfirmation) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [orderConfirmation]);

  const availableProducts = useMemo(
    () => products.filter((product) => product.is_available),
    [products],
  );

  const groupedProducts = useMemo(() => {
    const hasCategory = availableProducts.some((product) => {
      if (typeof product.category === "string") {
        return product.category.trim().length > 0;
      }
      return Boolean(product.category?.name);
    });

    const groups = new Map<string, Product[]>();

    for (const product of availableProducts) {
      const categoryName =
        typeof product.category === "string"
          ? product.category
          : product.category?.name;
      const groupName = hasCategory
        ? categoryName?.trim() || "Otros"
        : stationLabels[product.station];

      const list = groups.get(groupName) ?? [];
      list.push(product);
      groups.set(groupName, list);
    }

    const entries = Array.from(groups.entries());

    if (!hasCategory) {
      const order = ["Plancha", "Freidora"];
      entries.sort(
        ([left], [right]) => order.indexOf(left) - order.indexOf(right),
      );
    }

    return entries.map(([label, items]) => ({ label, items }));
  }, [availableProducts]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.qty, 0),
    [cartItems],
  );

  const subtotalCents = useMemo(
    () =>
      cartItems.reduce(
        (sum, item) => sum + item.qty * item.priceCents,
        0,
      ),
    [cartItems],
  );
  const deliveryFeeCents = useMemo(
    () => (isShippingOrderType(orderType) ? parseDeliveryFeeToCents(deliveryFeeInput) ?? 0 : 0),
    [deliveryFeeInput, orderType],
  );
  const totalCents = subtotalCents + deliveryFeeCents;
  const deliveryFeeError =
    isShippingOrderType(orderType) && parseDeliveryFeeToCents(deliveryFeeInput) === null
      ? "Ingresa un costo válido (ej. 25.00)."
      : null;

  const handleAddAlitasWithFlavor = (product: Product, flavor: string) => {
    const notes = buildFlavorNote(flavor);

    setCartItems((prev) => {
      const existing = prev.find(
        (item) => item.productId === product.id && item.notes.trim() === notes,
      );

      if (existing) {
        return prev.map((item) =>
          item.cartItemId === existing.cartItemId ? { ...item, qty: item.qty + 1 } : item,
        );
      }

      return [
        ...prev,
        {
          cartItemId: createCartItemId(),
          productId: product.id,
          name: product.name,
          priceCents: product.price_cents,
          station: product.station,
          qty: 1,
          notes,
          noIngredients: [],
          withIngredients: [],
          ingredientMode: "SIN",
          isAlitas: true,
          isIngredientCustomized: false,
        },
      ];
    });
  };

  const openItemCustomizerForAdd = (product: Product, requiredCount: number) => {
    setItemCustomizerState({
      mode: "add",
      product,
      productName: product.name,
      cartItemId: null,
      requiredCount,
      selectedIngredients: [],
      note: "",
    });
  };

  const openItemCustomizerForEdit = (item: CartItem) => {
    const targetCartItemId = ensureSingleUnitCartItem(item.cartItemId);
    const targetItem =
      cartItems.find((cartItem) => cartItem.cartItemId === targetCartItemId) ?? item;
    const product = products.find((productItem) => productItem.id === item.productId) ?? null;
    const rule = getIngredientCustomizationRule(product ?? { id: 0, name: targetItem.name, price_cents: 0, station: 'PLANCHA' as Station, is_available: true });
    const parsed = parseIngredientNote(targetItem.notes);

    setItemCustomizerState({
      mode: "edit",
      product,
      productName: targetItem.name,
      cartItemId: targetCartItemId,
      requiredCount: rule?.requiredCount ?? parsed.ingredients.length,
      selectedIngredients: parsed.ingredients,
      note: parsed.note,
    });
  };

  const closeItemCustomizer = () => {
    setItemCustomizerState({
      mode: "add",
      product: null,
      productName: null,
      cartItemId: null,
      requiredCount: 0,
      selectedIngredients: [],
      note: "",
    });
  };

  const handleToggleIngredient = (ingredient: string) => {
    setItemCustomizerState((prev) => {
      const exists = prev.selectedIngredients.includes(ingredient);
      if (exists) {
        return {
          ...prev,
          selectedIngredients: prev.selectedIngredients.filter(
            (item) => item !== ingredient,
          ),
        };
      }

      if (prev.selectedIngredients.length >= prev.requiredCount) {
        return prev;
      }

      return {
        ...prev,
        selectedIngredients: [...prev.selectedIngredients, ingredient],
      };
    });
  };

  const handleConfirmItemCustomization = () => {
    const {
      mode,
      product,
      cartItemId,
      requiredCount,
      selectedIngredients,
      note,
    } = itemCustomizerState;

    if (selectedIngredients.length !== requiredCount) {
      return;
    }

    const notes = buildIngredientNote(selectedIngredients, note);

    if (mode === "add" && product) {
      setCartItems((prev) => [
        ...prev,
        {
          cartItemId: createCartItemId(),
          productId: product.id,
          name: product.name,
          priceCents: product.price_cents,
          station: product.station,
          qty: 1,
          notes,
          noIngredients: [],
          withIngredients: [],
          ingredientMode: "SIN",
          isAlitas: false,
          isIngredientCustomized: true,
        },
      ]);
      closeItemCustomizer();
      return;
    }

    if (mode === "edit" && cartItemId) {
      setCartItems((prev) =>
        prev.map((item) =>
          item.cartItemId === cartItemId ? { ...item, notes, isIngredientCustomized: true } : item,
        ),
      );
      closeItemCustomizer();
    }
  };

  const openAlitasSelectorForAdd = (product: Product) => {
    setAlitasSelectorState({
      mode: "add",
      product,
      productName: product.name,
      cartItemId: null,
    });
  };

  const openAlitasSelectorForEdit = (item: CartItem) => {
    const targetCartItemId = ensureSingleUnitCartItem(item.cartItemId);
    const targetItem =
      cartItems.find((cartItem) => cartItem.cartItemId === targetCartItemId) ?? item;
    const product = products.find((productItem) => productItem.id === item.productId) ?? null;

    setAlitasSelectorState({
      mode: "edit",
      product,
      productName: targetItem.name,
      cartItemId: targetCartItemId,
    });
  };

  const closeAlitasSelector = () => {
    setAlitasSelectorState({
      mode: "add",
      product: null,
      productName: null,
      cartItemId: null,
    });
  };

  const handleSelectAlitasFlavor = (flavor: string) => {
    const notes = buildFlavorNote(flavor);

    if (alitasSelectorState.mode === "add" && alitasSelectorState.product) {
      handleAddAlitasWithFlavor(alitasSelectorState.product, flavor);
      closeAlitasSelector();
      return;
    }

    if (alitasSelectorState.mode === "edit" && alitasSelectorState.cartItemId) {
      setCartItems((prev) =>
        prev.map((item) =>
          item.cartItemId === alitasSelectorState.cartItemId ? { ...item, notes } : item,
        ),
      );
      closeAlitasSelector();
    }
  };

  const handleAddItem = (product: Product) => {
    const ingredientRule = getIngredientCustomizationRule(product);

    if (ingredientRule) {
      openItemCustomizerForAdd(product, ingredientRule.requiredCount);
      return;
    }

    if (isAlitasProduct(product)) {
      openAlitasSelectorForAdd(product);
      return;
    }

    setCartItems((prev) => {
      const existing = prev.find(
        (item) => item.productId === product.id && item.notes.trim() === "",
      );
      if (existing) {
        return prev.map((item) =>
          item.cartItemId === existing.cartItemId
            ? { ...item, qty: item.qty + 1 }
            : item,
        );
      }
      return [
        ...prev,
        {
          cartItemId: createCartItemId(),
          productId: product.id,
          name: product.name,
          priceCents: product.price_cents,
          station: product.station,
          qty: 1,
          notes: "",
          noIngredients: [],
          withIngredients: [],
          ingredientMode: product.customization_config?.type === "none"
            ? "SIN"
            : isHamburguesasCategory(normalizeCategoryName(product.category))
              ? "CON"
              : "SIN",
          isAlitas: false,
          isIngredientCustomized: false,
        },
      ];
    });
  };

  const ensureSingleUnitCartItem = (cartItemId: string) => {
    const target = cartItems.find((item) => item.cartItemId === cartItemId);
    if (!target || target.qty <= 1) {
      return cartItemId;
    }

    const splitCartItemId = createCartItemId();

    setCartItems((prev) =>
      prev.flatMap((item) => {
        if (item.cartItemId !== cartItemId || item.qty <= 1) {
          return [item];
        }

        return [
          { ...item, qty: item.qty - 1 },
          { ...item, cartItemId: splitCartItemId, qty: 1 },
        ];
      }),
    );

    return splitCartItemId;
  };

  const handleQtyChange = (cartItemId: string, delta: number) => {
    setCartItems((prev) => {
      const target = prev.find((item) => item.cartItemId === cartItemId);
      if (!target) {
        return prev;
      }

      if (delta > 0 && hasItemCustomization(target)) {
        return [...prev, { ...target, cartItemId: createCartItemId(), qty: 1 }];
      }

      return prev
        .map((item) =>
          item.cartItemId === cartItemId ? { ...item, qty: item.qty + delta } : item,
        )
        .filter((item) => item.qty > 0);
    });
  };

  const openWithoutModal = (item: CartItem) => {
    const targetCartItemId = ensureSingleUnitCartItem(item.cartItemId);
    const targetItem =
      cartItems.find((cartItem) => cartItem.cartItemId === targetCartItemId) ?? item;

    const product = products.find((productItem) => productItem.id === targetItem.productId);
    const isHamburguesa = isHamburguesasCategory(normalizeCategoryName(product?.category ?? null));
    const sinOptions: readonly string[] =
      product?.customization_config?.type === "sin_list"
        ? product.customization_config.options
        : WITHOUT_INGREDIENT_OPTIONS;
    const selectedWith =
      targetItem.withIngredients.length > 0
        ? sortIngredientsByOptionOrder(targetItem.withIngredients, sinOptions)
        : targetItem.ingredientMode === "CON"
          ? sortIngredientsByOptionOrder(targetItem.noIngredients, sinOptions)
          : [];

    setWithoutModalState({
      cartItemId: targetCartItemId,
      selectedWithout: sortIngredientsByOptionOrder(targetItem.noIngredients, sinOptions),
      selectedWith,
      isHamburguesa,
      sinOptions,
    });
  };

  const closeWithoutModal = () => {
    setWithoutModalState(null);
  };

  const toggleWithoutIngredient = (ingredient: string) => {
    setWithoutModalState((prev) => {
      if (!prev) {
        return prev;
      }

      const exists = prev.selectedWithout.includes(ingredient);
      const nextWithout = exists
        ? prev.selectedWithout.filter((item) => item !== ingredient)
        : [...prev.selectedWithout, ingredient];

      return {
        ...prev,
        selectedWithout: nextWithout,
        selectedWith: prev.selectedWith.filter((item) => item !== ingredient),
      };
    });
  };

  const toggleWithIngredient = (ingredient: string) => {
    setWithoutModalState((prev) => {
      if (!prev) {
        return prev;
      }

      const exists = prev.selectedWith.includes(ingredient);
      const nextWith = exists
        ? prev.selectedWith.filter((item) => item !== ingredient)
        : [...prev.selectedWith, ingredient];

      return {
        ...prev,
        selectedWith: nextWith,
        selectedWithout: prev.selectedWithout.filter((item) => item !== ingredient),
      };
    });
  };

  const saveWithoutIngredients = () => {
    if (!withoutModalState) {
      return;
    }

    setCartItems((prev) =>
      prev.map((item) =>
        item.cartItemId === withoutModalState.cartItemId
          ? {
              ...item,
              noIngredients: sortIngredientsByOptionOrder(withoutModalState.selectedWithout, withoutModalState.sinOptions),
              withIngredients: withoutModalState.isHamburguesa
                ? sortIngredientsByOptionOrder(withoutModalState.selectedWith, withoutModalState.sinOptions).filter(
                    (ingredient) =>
                      !withoutModalState.selectedWithout.includes(ingredient),
                  )
                : [],
              ingredientMode: "SIN",
            }
          : item,
      ),
    );
    closeWithoutModal();
  };

  const clearWithoutIngredients = (cartItemId: string) => {
    setCartItems((prev) =>
      prev.map((item) =>
        item.cartItemId === cartItemId
          ? { ...item, noIngredients: [], withIngredients: [], ingredientMode: "SIN" }
          : item,
      ),
    );
  };

  const handleConfirmDeliveryAddress = () => {
    const name = deliveryFormName.trim();
    const phone = deliveryFormPhone.trim();
    const street = deliveryFormStreet.trim();
    const neighborhood = deliveryFormNeighborhood.trim();
    if (!name || !phone || !street || !neighborhood) {
      setDeliveryFormError("Por favor completa nombre, teléfono, calle y colonia.");
      return;
    }
    setDeliveryFormError(null);
    setDeliveryAddress({ name, phone, street, neighborhood, references: deliveryFormReferences.trim() });
    setIsDeliveryFormOpen(false);
    setOrderType("DELIVERY");
  };

  const handleResetOrder = () => {
    setOrderType(null);
    setCartItems([]);
    setOrderNotes("");
    setDeliveryFeeInput("");
    setOrderConfirmation(null);
    setSubmitError(null);
    setPrintError(null);
    setIsConfirmOpen(false);
    setIsCartSheetOpen(false);
    setDeliveryAddress(null);
    setDeliveryFormName("");
    setDeliveryFormPhone("");
    setDeliveryFormStreet("");
    setDeliveryFormNeighborhood("");
    setDeliveryFormReferences("");
    setDeliveryFormError(null);
    setIsDeliveryFormOpen(false);
    closeAlitasSelector();
    closeItemCustomizer();
  };

  const handleClearCart = () => {
    setCartItems([]);
    setSubmitError(null);
    closeAlitasSelector();
    closeItemCustomizer();
  };

  const markCustomerPrinted = useCallback(async (orderId: string) => {
    await fetch(`/api/orders/${orderId}/printed`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "customer" }),
    });
  }, []);

  const handlePrintCustomerTicket = useCallback(
    async (orderId: string, ticketText: string) => {
      setIsPrinting(true);
      setPrintError(null);
      try {
        await printRawBT(ticketText);
        await markCustomerPrinted(orderId);
      } catch (error) {
        setPrintError(
          error instanceof Error
            ? `No se pudo imprimir: ${error.message}`
            : "No se pudo imprimir el ticket.",
        );
      } finally {
        setIsPrinting(false);
      }
    },
    [markCustomerPrinted],
  );

  const handleSubmitOrder = async () => {
    if (!orderType || cartItems.length === 0) {
      return;
    }
    if (!hasCustomerSession && deliveryFeeError) {
      setSubmitError(deliveryFeeError);
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const fetchHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (hasCustomerSession) {
        const { data: { session } } = await supabaseBrowser.auth.getSession();
        if (session?.access_token) {
          fetchHeaders["Authorization"] = `Bearer ${session.access_token}`;
        }
      }

      const isCustomerDelivery = hasCustomerSession && orderType === "DELIVERY";
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: fetchHeaders,
        body: JSON.stringify({
          type: orderType,
          customer_name: isCustomerDelivery ? (deliveryAddress?.name ?? null) : null,
          customer_phone: isCustomerDelivery ? (deliveryAddress?.phone ?? null) : null,
          address_json: isCustomerDelivery && deliveryAddress
            ? {
                street: deliveryAddress.street,
                neighborhood: deliveryAddress.neighborhood,
                references: deliveryAddress.references || null,
              }
            : null,
          notes: orderNotes.trim() || null,
          delivery_fee_cents: hasCustomerSession ? 0 : deliveryFeeCents,
          items: cartItems.flatMap((item) => {
            const formattedNotes = formatItemNotes(item) || null;

            if (!formattedNotes || item.qty === 1) {
              return [
                {
                  product_id: item.productId,
                  name_snapshot: item.name,
                  price_cents_snapshot: item.priceCents,
                  qty: item.qty,
                  station: item.station,
                  notes: formattedNotes,
                },
              ];
            }

            return Array.from({ length: item.qty }, () => ({
              product_id: item.productId,
              name_snapshot: item.name,
              price_cents_snapshot: item.priceCents,
              qty: 1,
              station: item.station,
              notes: formattedNotes,
            }));
          }),
        }),
      });
      const payload = await response.json();
      if (response.status === 409 && payload?.error === "catalog_changed") {
        // Catalog was updated — refresh products and update cart prices
        const refreshRes = await fetch("/api/products");
        if (refreshRes.ok) {
          const refreshData = await refreshRes.json() as { data?: Product[] };
          const freshProducts: Product[] = refreshData.data ?? [];
          setProducts(freshProducts);
          setCartItems((prev) =>
            prev.map((cartItem) => {
              const fresh = freshProducts.find((p) => p.id === cartItem.productId);
              return fresh ? { ...cartItem, priceCents: fresh.price_cents } : cartItem;
            })
          );
        }
        setSubmitError("El catálogo se actualizó. Revisa los precios antes de confirmar.");
        return;
      }
      if (!response.ok) {
        const errorMessage =
          typeof payload?.error === "string"
            ? payload.error
            : payload?.error
              ? JSON.stringify(payload.error)
              : "No se pudo crear el pedido.";
        throw new Error(errorMessage);
      }

      const orderId = String(payload?.order_id ?? "");
      const ticketText = String(payload?.ticket_text ?? "");

      setOrderConfirmation({
        orderNumber: payload?.order_number ?? 0,
        orderId,
        items: cartItems,
        type: orderType,
        ticketText,
      });
      if (orderId && ticketText) {
        await handlePrintCustomerTicket(orderId, ticketText);
      } else {
        setPrintError("No se recibió el ticket para imprimir.");
      }

      setCartItems([]);
      setOrderNotes("");
      setDeliveryFeeInput("");
      setIsConfirmOpen(false);
      setIsCartSheetOpen(false);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "No se pudo crear el pedido.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryPrint = async () => {
    if (!orderConfirmation) {
      return;
    }
    await handlePrintCustomerTicket(
      orderConfirmation.orderId,
      orderConfirmation.ticketText,
    );
  };

  const handleOpenConfirm = () => {
    setIsConfirmOpen(true);
    setIsCartSheetOpen(false);
    closeAlitasSelector();
    closeItemCustomizer();
  };

  if (!orderType && !orderConfirmation) {
    if (hasCustomerSession) {
      return (
        <div className="min-h-screen bg-transparent px-6 py-10 text-ink sm:px-10">
          <section className="mx-auto flex w-full max-w-5xl flex-col gap-10">
            <TopBar>
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  Mi pedido
                </p>
                <h1 className="text-4xl font-bold text-ink">
                  {customerUsername ? `Hola, ${customerUsername}` : "¿Cómo pedimos?"}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/cliente" className={topBarSecondaryLink}>
                  Mi cuenta
                </Link>
                <StatusBadge status="nuevo" />
              </div>
            </TopBar>

            <Card className="space-y-4">
              <CardTitle>¿Cómo quieres tu pedido?</CardTitle>
              <CardDescription>
                Elige si lo recoges en el local o lo recibimos a domicilio.
              </CardDescription>
            </Card>

            <BottomActions className="gap-6">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  Tipo de entrega
                </p>
                <p className="text-lg font-semibold">
                  Selecciona una opción para continuar.
                </p>
              </div>
              <div className="flex flex-wrap gap-4">
                <Button size="xl" onClick={() => setOrderType("TAKEOUT")}>
                  Recoger en Cachu
                </Button>
                <Button
                  size="xl"
                  variant="secondary"
                  onClick={() => setIsDeliveryFormOpen(true)}
                >
                  A domicilio
                </Button>
              </div>
            </BottomActions>
          </section>

          {isDeliveryFormOpen ? (
            <Modal onClose={() => { setIsDeliveryFormOpen(false); setDeliveryFormError(null); }}>
              <ModalPanel className="max-w-lg space-y-5">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                    Entrega a domicilio
                  </p>
                  <h2 className="text-2xl font-bold text-ink">¿A dónde enviamos?</h2>
                </div>
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-muted" htmlFor="df-name">
                      Nombre de quien recibe
                    </label>
                    <Input
                      id="df-name"
                      placeholder="Nombre completo"
                      value={deliveryFormName}
                      onChange={(e) => setDeliveryFormName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-muted" htmlFor="df-phone">
                      Teléfono
                    </label>
                    <Input
                      id="df-phone"
                      type="tel"
                      placeholder="10 dígitos"
                      value={deliveryFormPhone}
                      onChange={(e) => setDeliveryFormPhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-muted" htmlFor="df-street">
                      Calle y número
                    </label>
                    <Input
                      id="df-street"
                      placeholder="Ej. Av. Principal 123"
                      value={deliveryFormStreet}
                      onChange={(e) => setDeliveryFormStreet(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-muted" htmlFor="df-neighborhood">
                      Colonia
                    </label>
                    <Input
                      id="df-neighborhood"
                      placeholder="Nombre de la colonia"
                      value={deliveryFormNeighborhood}
                      onChange={(e) => setDeliveryFormNeighborhood(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-muted" htmlFor="df-references">
                      Referencias (opcional)
                    </label>
                    <Input
                      id="df-references"
                      placeholder="Ej. Casa azul, entre calles..."
                      value={deliveryFormReferences}
                      onChange={(e) => setDeliveryFormReferences(e.target.value)}
                    />
                  </div>
                  {deliveryFormError ? (
                    <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                      {deliveryFormError}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button size="lg" onClick={handleConfirmDeliveryAddress}>
                    Confirmar dirección
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    type="button"
                    onClick={() => { setIsDeliveryFormOpen(false); setDeliveryFormError(null); }}
                  >
                    Cancelar
                  </Button>
                </div>
              </ModalPanel>
            </Modal>
          ) : null}
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-transparent px-6 py-10 text-ink sm:px-10">
        <section className="mx-auto flex w-full max-w-5xl flex-col gap-10">
          <TopBar>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Kiosco local
              </p>
              <h1 className="text-4xl font-bold text-ink">Nuevo pedido</h1>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {isStaffMode ? (
                <>
                  <Link href="/cocina" className={topBarPrimaryLink}>
                    Cocina
                  </Link>
                  <Link href="/ui-kit" className={topBarSecondaryLink}>
                    UI Kit
                  </Link>
                </>
              ) : null}
              <Link href="/cliente/login" className={topBarSecondaryLink}>
                Iniciar sesión
              </Link>
              <StatusBadge status="nuevo" />
            </div>
          </TopBar>

          <Card className="space-y-4">
            <CardTitle>Elige el tipo de pedido</CardTitle>
            <CardDescription>
              Selecciona cómo se entregará la orden. No se requiere número de
              mesa.
            </CardDescription>
          </Card>

          <BottomActions className="gap-6">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Selección rápida
              </p>
              <p className="text-lg font-semibold">
                El cliente elige y continuamos al menú.
              </p>
            </div>
            <div className="flex flex-wrap gap-4">
              <Button size="xl" onClick={() => setOrderType("DINEIN")}>
                Comer aquí
              </Button>
              <Button
                size="xl"
                variant="secondary"
                onClick={() => setOrderType("TAKEOUT")}
              >
                Para llevar
              </Button>
            </div>
          </BottomActions>
        </section>
      </div>
    );
  }

  if (orderConfirmation) {
    if (hasCustomerSession) {
      return (
        <div className="min-h-screen bg-transparent px-6 py-10 text-ink sm:px-10">
          <section className="mx-auto flex w-full max-w-4xl flex-col gap-10">
            <TopBar>
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  Pedido confirmado
                </p>
                <h1 className="text-4xl font-bold text-ink">
                  ¡Gracias por tu compra!
                </h1>
              </div>
              <StatusBadge status="listo" />
            </TopBar>

            <Card className="space-y-6 text-center">
              <div className="space-y-3">
                <p className="text-lg font-semibold text-muted">
                  Pedido #{String(orderConfirmation.orderNumber).padStart(3, "0")}
                </p>
                <p className="text-6xl font-bold text-ink">
                  {String(orderConfirmation.orderNumber).padStart(3, "0")}
                </p>
                <p className="text-base text-muted">
                  {typeLabels[orderConfirmation.type]}
                </p>
              </div>
              <div className="text-left">
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  Resumen
                </p>
                <ul className="mt-3 space-y-2 text-base font-semibold text-ink">
                  {orderConfirmation.items.map((item) => (
                    <li
                      key={item.cartItemId}
                      className="flex items-center justify-between"
                    >
                      <span>
                        {item.qty}× {item.name}
                      </span>
                      <span>{formatCurrency(item.priceCents * item.qty)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>

            <BottomActions>
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  ¿Qué sigue?
                </p>
                <p className="text-lg font-semibold">
                  Tu pedido está en camino a cocina.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link href="/cliente" className={topBarPrimaryLink}>
                  Volver a mi cuenta
                </Link>
                <Button size="xl" variant="secondary" onClick={handleResetOrder}>
                  Nuevo pedido
                </Button>
              </div>
            </BottomActions>
          </section>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-transparent px-6 py-10 text-ink sm:px-10">
        <section className="mx-auto flex w-full max-w-4xl flex-col gap-10">
          <TopBar>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Pedido confirmado
              </p>
              <h1 className="text-4xl font-bold text-ink">
                ¡Gracias por tu compra!
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {isStaffMode ? (
                <>
                  <Link href="/cocina" className={topBarPrimaryLink}>
                    Cocina
                  </Link>
                  <Link href="/ui-kit" className={topBarSecondaryLink}>
                    UI Kit
                  </Link>
                </>
              ) : null}
              <StatusBadge status="listo" />
            </div>
          </TopBar>

          <Card className="space-y-6 text-center">
            {printError ? (
              <CardDescription className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-left text-rose-700">
                {printError}
              </CardDescription>
            ) : (
              <CardDescription className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-left text-emerald-700">
                Ticket enviado a impresión.
              </CardDescription>
            )}
            <div className="space-y-3">
              <p className="text-lg font-semibold text-muted">
                Pedido #
                {String(orderConfirmation.orderNumber).padStart(3, "0")}
              </p>
              <p className="text-6xl font-bold text-ink">
                {String(orderConfirmation.orderNumber).padStart(3, "0")}
              </p>
              <p className="text-base text-muted">
                {typeLabels[orderConfirmation.type]}
              </p>
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Resumen
              </p>
              <ul className="mt-3 space-y-2 text-base font-semibold text-ink">
                {orderConfirmation.items.map((item) => (
                  <li
                    key={item.cartItemId}
                    className="flex items-center justify-between"
                  >
                    <span>
                      {item.qty}× {item.name}
                    </span>
                    <span>{formatCurrency(item.priceCents * item.qty)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <BottomActions>
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Pedido ID
              </p>
              <p className="text-lg font-semibold">
                #{orderConfirmation.orderId}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                size="xl"
                variant="secondary"
                onClick={() => void handleRetryPrint()}
                disabled={isPrinting}
              >
                {isPrinting ? "Imprimiendo..." : "Reimprimir ticket"}
              </Button>
              <Button size="xl" onClick={handleResetOrder}>
                Nuevo pedido
              </Button>
            </div>
          </BottomActions>
        </section>
      </div>
    );
  }

  const cartItemsContent =
    cartItems.length === 0 ? (
      <p className="text-base text-muted">
        Agrega productos para comenzar el pedido.
      </p>
    ) : (
      <div className="space-y-4">
        {cartItems.map((item) => (
          <div
            key={item.cartItemId}
            className="space-y-2 rounded-2xl border border-border bg-surface-2/90 p-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-lg font-semibold text-ink">{item.name}</p>
                <p className="text-sm text-muted">
                  {stationLabels[item.station]} •{" "}
                  {formatCurrency(item.priceCents)}
                </p>
                {item.notes.trim() ? (
                  <p className="text-sm text-muted">{item.notes}</p>
                ) : null}
                {item.noIngredients.length > 0 ? (
                  <p className="text-sm text-muted">
                    {formatNotesFromWithout(sortIngredientsByOptionOrder(item.noIngredients))}
                  </p>
                ) : null}
                {item.withIngredients.length > 0 ? (
                  <p className="text-sm text-muted">
                    {formatNotesFromWith(
                      sortIngredientsByOptionOrder(item.withIngredients).filter(
                        (ingredient) => !item.noIngredients.includes(ingredient),
                      ),
                    )}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="md"
                  variant="secondary"
                  onClick={() => handleQtyChange(item.cartItemId, -1)}
                  type="button"
                >
                  -
                </Button>
                <span className="text-lg font-semibold">{item.qty}</span>
                <Button
                  size="md"
                  onClick={() => handleQtyChange(item.cartItemId, 1)}
                  type="button"
                >
                  +
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {item.isAlitas ? (
                <Button
                  size="md"
                  variant="secondary"
                  type="button"
                  onClick={() => openAlitasSelectorForEdit(item)}
                >
                  Cambiar sabor
                </Button>
              ) : null}
              {item.isIngredientCustomized ? (
                <Button
                  size="md"
                  variant="secondary"
                  type="button"
                  onClick={() => openItemCustomizerForEdit(item)}
                >
                  Editar ingredientes
                </Button>
              ) : null}
              {products.find((p) => p.id === item.productId)?.customization_config?.type !== "none" ? (
                <Button
                  size="md"
                  variant="secondary"
                  type="button"
                  onClick={() => openWithoutModal(item)}
                >
                  Personalizar
                </Button>
              ) : null}
              {item.noIngredients.length > 0 ? (
                <Button
                  size="md"
                  variant="secondary"
                  type="button"
                  onClick={() => clearWithoutIngredients(item.cartItemId)}
                >
                  Limpiar
                </Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    );

  const withoutModalItem = withoutModalState
    ? cartItems.find((item) => item.cartItemId === withoutModalState.cartItemId) ?? null
    : null;
  const withoutModalPrefix = withoutModalItem?.ingredientMode === "CON" ? "CON" : "SIN";

  return (
    <div className="min-h-screen bg-transparent px-6 pb-28 pt-10 text-ink sm:px-10 md:pb-10">
      <section className="mx-auto flex w-full max-w-6xl flex-col gap-8">
        <TopBar>
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">
              Kiosco local
            </p>
            <h1 className="text-3xl font-bold text-ink">Menú</h1>
            <p className="text-base font-semibold text-muted">
              {orderType ? typeLabels[orderType] : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={hasCustomerSession ? "/cliente" : "/cliente/login"}
              className={topBarSecondaryLink}
            >
              {hasCustomerSession ? "Mi cuenta" : "Iniciar sesión"}
            </Link>
            {isStaffMode ? (
              <>
                <Link href="/cocina" className={topBarPrimaryLink}>
                  Cocina
                </Link>
                <Link href="/ui-kit" className={topBarSecondaryLink}>
                  UI Kit
                </Link>
              </>
            ) : null}
            <Button
              size="lg"
              variant="secondary"
              onClick={handleResetOrder}
              type="button"
            >
              Cambiar tipo
            </Button>
            <StatusBadge status="nuevo" />
          </div>
        </TopBar>

        <div className="grid gap-6 md:grid-cols-[1.6fr_0.9fr]">
          <section className="space-y-8">
            <Card className="space-y-2">
              <CardTitle>Selecciona productos</CardTitle>
              <CardDescription>
                Productos disponibles por estación o categoría. Toca para
                agregar al carrito.
              </CardDescription>
            </Card>

            {isLoadingProducts ? (
              <Card>
                <p className="text-lg font-semibold text-ink">
                  Cargando productos...
                </p>
              </Card>
            ) : productsError ? (
              <Card className="space-y-4 border-rose-200 bg-rose-50/70">
                <p className="text-lg font-semibold text-rose-800">
                  {productsError}
                </p>
                <Button
                  size="md"
                  variant="secondary"
                  onClick={() => void loadProducts(true)}
                  type="button"
                >
                  Reintentar
                </Button>
              </Card>
            ) : groupedProducts.length === 0 ? (
              <Card>
                <p className="text-lg font-semibold text-ink">
                  No hay productos disponibles.
                </p>
              </Card>
            ) : (
              groupedProducts.map((group) => (
                <div key={group.label} className="space-y-4">
                  <h2 className="text-2xl font-bold text-ink">
                    {group.label}
                  </h2>
                  <div className="grid gap-4 lg:grid-cols-2">
                    {group.items.map((product) => (
                      <ProductCard
                        key={product.id}
                        title={product.name}
                        description={product.description ?? "Sin descripción"}
                        price={formatCurrency(product.price_cents)}
                        tag={stationLabels[product.station]}
                        imageUrl={product.image_url}
                        onAction={() => handleAddItem(product)}
                        actionLabel="Agregar"
                      />
                    ))}
                  </div>
                </div>
              ))
            )}
          </section>

          <aside
            id="kiosco-cart"
            className="hidden md:sticky md:top-[72px] md:flex md:max-h-[calc(100vh-96px)] md:flex-col md:gap-6"
          >
            <Card className="flex min-h-0 flex-1 flex-col space-y-4">
              <div className="flex items-center justify-between">
                <CardTitle>Carrito</CardTitle>
                <span className="text-sm font-semibold text-muted">
                  {cartCount} items
                </span>
              </div>
              <div className="min-h-0 space-y-4 overflow-y-auto pr-2">
                {cartItemsContent}
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <CardTitle>Resumen</CardTitle>
                <span className="text-sm font-semibold text-muted">
                  {orderType ? typeLabels[orderType] : ""}
                </span>
              </div>
              <div className="space-y-2 text-base text-ink">
                <div className="flex items-center justify-between">
                  <span>Subtotal</span>
                  <span>{formatCurrency(subtotalCents)}</span>
                </div>
                {isShippingOrderType(orderType) ? (
                  <div className="flex items-center justify-between">
                    <span>Costo de envío</span>
                    <span>{formatCurrency(deliveryFeeCents)}</span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between text-xl font-bold">
                  <span>Total</span>
                  <span>{formatCurrency(totalCents)}</span>
                </div>
              </div>
              {isShippingOrderType(orderType) && !hasCustomerSession ? (
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-muted">
                    Costo de envío
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    placeholder="25.00"
                    value={deliveryFeeInput}
                    onChange={(event) => setDeliveryFeeInput(event.target.value)}
                  />
                  {deliveryFeeError ? (
                    <p className="text-sm font-semibold text-rose-700">
                      {deliveryFeeError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <Input
                placeholder="Notas generales del pedido"
                value={orderNotes}
                onChange={(event) => setOrderNotes(event.target.value)}
              />
              {submitError ? (
                <p className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-ink">
                  {submitError}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <Button
                  size="xl"
                  onClick={handleOpenConfirm}
                  disabled={cartItems.length === 0}
                >
                  Confirmar pedido
                </Button>
                {cartItems.length > 0 ? (
                  <Button
                    size="xl"
                    variant="secondary"
                    onClick={handleClearCart}
                    type="button"
                  >
                    Vaciar
                  </Button>
                ) : null}
              </div>
            </Card>
          </aside>
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
              Carrito
            </p>
            <p className="text-sm font-semibold text-ink">
              {cartCount} items · {formatCurrency(totalCents)}
            </p>
          </div>
          <Button
            size="lg"
            className="relative"
            onClick={() => setIsCartSheetOpen(true)}
            disabled={cartItems.length === 0}
          >
            Ver carrito
            <span className="absolute -right-2 -top-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-cta px-2 text-xs font-bold text-on-primary">
              {cartCount}
            </span>
          </Button>
        </div>
      </div>

      {isCartSheetOpen ? (
        <Modal
          onClose={() => setIsCartSheetOpen(false)}
          className="items-end p-4 md:hidden"
        >
          <ModalPanel className="max-w-lg rounded-b-none rounded-t-3xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                  Tu carrito
                </p>
                <h2 className="text-2xl font-bold text-ink">Revisa tu orden</h2>
              </div>
              <Button
                size="md"
                variant="secondary"
                onClick={() => setIsCartSheetOpen(false)}
                type="button"
                aria-label="Cerrar carrito"
              >
                X
              </Button>
            </div>
            <div className="mt-6 space-y-6">
              <Card className="space-y-4">
                <div className="flex items-center justify-between">
                  <CardTitle>Carrito</CardTitle>
                  <span className="text-sm font-semibold text-muted">
                    {cartCount} items
                  </span>
                </div>
                {cartItemsContent}
              </Card>

              <Card className="space-y-4">
                <div className="flex items-center justify-between">
                  <CardTitle>Resumen</CardTitle>
                  <span className="text-sm font-semibold text-muted">
                    {orderType ? typeLabels[orderType] : ""}
                  </span>
                </div>
                <div className="space-y-2 text-base text-ink">
                  <div className="flex items-center justify-between">
                    <span>Subtotal</span>
                    <span>{formatCurrency(subtotalCents)}</span>
                  </div>
                  {isShippingOrderType(orderType) ? (
                    <div className="flex items-center justify-between">
                      <span>Costo de envío</span>
                      <span>{formatCurrency(deliveryFeeCents)}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between text-xl font-bold">
                    <span>Total</span>
                    <span>{formatCurrency(totalCents)}</span>
                  </div>
                </div>
                {isShippingOrderType(orderType) && !hasCustomerSession ? (
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-muted">
                      Costo de envío
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      placeholder="25.00"
                      value={deliveryFeeInput}
                      onChange={(event) => setDeliveryFeeInput(event.target.value)}
                    />
                    {deliveryFeeError ? (
                      <p className="text-sm font-semibold text-rose-700">
                        {deliveryFeeError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <Input
                  placeholder="Notas generales del pedido"
                  value={orderNotes}
                  onChange={(event) => setOrderNotes(event.target.value)}
                />
                {submitError ? (
                  <p className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-ink">
                    {submitError}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-3">
                  <Button
                    size="xl"
                    onClick={handleOpenConfirm}
                    disabled={cartItems.length === 0}
                  >
                    Confirmar pedido
                  </Button>
                  {cartItems.length > 0 ? (
                    <Button
                      size="xl"
                      variant="secondary"
                      onClick={handleClearCart}
                      type="button"
                    >
                      Vaciar
                    </Button>
                  ) : null}
                </div>
              </Card>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {isConfirmOpen ? (
        <Modal onClose={() => setIsConfirmOpen(false)}>
          <ModalPanel className="max-w-2xl space-y-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Confirmar pedido
              </p>
              <h2 className="text-2xl font-bold text-ink">
                {orderType ? typeLabels[orderType] : ""}
              </h2>
            </div>
            <div className="space-y-2 text-base text-ink">
              {cartItems.map((item) => (
                <div
                  key={item.cartItemId}
                  className="flex items-center justify-between"
                >
                  <span>
                    {item.qty}× {item.name}
                  </span>
                  <span>{formatCurrency(item.priceCents * item.qty)}</span>
                </div>
              ))}
              {isShippingOrderType(orderType) ? (
                <div className="flex items-center justify-between">
                  <span>Costo de envío</span>
                  <span>{formatCurrency(deliveryFeeCents)}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between text-lg font-bold">
                <span>Total</span>
                <span>{formatCurrency(totalCents)}</span>
              </div>
            </div>
            {submitError ? (
              <p className="rounded-2xl border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-ink">
                {submitError}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button
                size="lg"
                onClick={handleSubmitOrder}
                disabled={isSubmitting}
              >
                {isSubmitting ? "Enviando..." : "Confirmar"}
              </Button>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => setIsConfirmOpen(false)}
                disabled={isSubmitting}
              >
                Revisar
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      {withoutModalState ? (
        <Modal onClose={closeWithoutModal}>
          <ModalPanel className="flex max-h-[85vh] max-w-xl flex-col gap-5 overflow-hidden">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                {withoutModalState.isHamburguesa
                  ? "Personalizar hamburguesa"
                  : withoutModalPrefix === "CON"
                    ? "Personalizar ingredientes"
                    : "Quitar ingredientes"}
              </p>
              <h2 className="text-2xl font-bold text-ink">
                {withoutModalState.isHamburguesa
                  ? "Personaliza ingredientes"
                  : withoutModalPrefix === "CON"
                    ? "Selecciona lo que va CON"
                    : "Selecciona lo que va SIN"}
              </h2>
            </div>
            <div className="flex-1 overflow-y-auto pr-1 pb-2">
              {withoutModalState.isHamburguesa ? (
                <div className="space-y-5 pb-4">
                  <div className="space-y-3">
                    <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                      QUITAR INGREDIENTES — Selecciona lo que va SIN
                    </p>
                    <div className="flex flex-wrap gap-3">
                      {withoutModalState.sinOptions.map((ingredient) => {
                        const isSelected = withoutModalState.selectedWithout.includes(ingredient);
                        return (
                          <button
                            key={`without-${ingredient}`}
                            type="button"
                            onClick={() => toggleWithoutIngredient(ingredient)}
                            className={`min-h-11 rounded-full border px-4 text-base font-semibold transition-colors ${
                              isSelected
                                ? "border-cta bg-cta text-on-primary"
                                : "border-border bg-surface-2 text-ink hover:bg-surface"
                            }`}
                          >
                            SIN {ingredient}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-3">
                    <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                      AGREGAR / SOLO CON — Selecciona lo que va CON
                    </p>
                    <div className="flex flex-wrap gap-3">
                      {withoutModalState.sinOptions.map((ingredient) => {
                        const isSelected = withoutModalState.selectedWith.includes(ingredient);
                        return (
                          <button
                            key={`with-${ingredient}`}
                            type="button"
                            onClick={() => toggleWithIngredient(ingredient)}
                            className={`min-h-11 rounded-full border px-4 text-base font-semibold transition-colors ${
                              isSelected
                                ? "border-cta bg-cta text-on-primary"
                                : "border-border bg-surface-2 text-ink hover:bg-surface"
                            }`}
                          >
                            CON {ingredient}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-sm text-muted">
                    Si eliges un ingrediente en ambos grupos, se mantiene en SIN.
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3 pb-4">
                  {withoutModalState.sinOptions.map((ingredient) => {
                    const isSelected = withoutModalState.selectedWithout.includes(ingredient);
                    return (
                      <button
                        key={ingredient}
                        type="button"
                        onClick={() => toggleWithoutIngredient(ingredient)}
                        className={`min-h-11 rounded-full border px-4 text-base font-semibold transition-colors ${
                          isSelected
                            ? "border-cta bg-cta text-on-primary"
                            : "border-border bg-surface-2 text-ink hover:bg-surface"
                        }`}
                      >
                        {withoutModalPrefix} {ingredient}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="sticky bottom-0 -mx-5 mt-1 flex flex-wrap gap-3 border-t border-border bg-surface px-5 py-3">
              <Button
                size="lg"
                onClick={closeWithoutModal}
                variant="secondary"
                type="button"
              >
                Cancelar
              </Button>
              <Button size="lg" onClick={saveWithoutIngredients} type="button">
                Guardar
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      ) : null}

      <ItemCustomizerModal
        isOpen={Boolean(itemCustomizerState.productName)}
        productName={itemCustomizerState.productName ?? "Producto"}
        options={
          itemCustomizerState.product?.customization_config?.type === "ingredient_pick"
            ? itemCustomizerState.product.customization_config.options
            : INGREDIENT_OPTIONS
        }
        requiredCount={itemCustomizerState.requiredCount}
        selectedOptions={itemCustomizerState.selectedIngredients}
        note={itemCustomizerState.note}
        onToggleOption={handleToggleIngredient}
        onNoteChange={(value) =>
          setItemCustomizerState((prev) => ({ ...prev, note: value }))
        }
        onConfirm={handleConfirmItemCustomization}
        onClose={closeItemCustomizer}
      />

      {alitasSelectorState.productName ? (
        <Modal onClose={closeAlitasSelector}>
          <ModalPanel className="max-w-lg space-y-4 border-cta/40 bg-surface-2">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                Selecciona sabor
              </p>
              <h2 className="text-2xl font-bold text-ink">
                {alitasSelectorState.productName ?? "Alitas"}
              </h2>
            </div>
            <div className="grid gap-3">
              {(alitasSelectorState.product?.customization_config?.type === "flavor_picker"
                ? alitasSelectorState.product.customization_config.options
                : ALITAS_FLAVORS
              ).map((flavor) => (
                <Button
                  key={flavor}
                  size="xl"
                  type="button"
                  onClick={() => handleSelectAlitasFlavor(flavor)}
                >
                  {flavor}
                </Button>
              ))}
            </div>
            <Button
              size="lg"
              variant="secondary"
              onClick={closeAlitasSelector}
              type="button"
            >
              Cancelar
            </Button>
          </ModalPanel>
        </Modal>
      ) : null}
    </div>
  );
}

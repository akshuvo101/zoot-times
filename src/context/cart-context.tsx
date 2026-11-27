"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { products, type Product } from "@/lib/products";
import { normalizeStoredCart } from "@/lib/cart-normalization";

export type CartLine = {
  product: Product;
  quantity: number;
};

type CartContextType = {
  lines: CartLine[];
  itemCount: number;
  subtotal: number;
  isReady: boolean;
  toast: string;
  addItem: (product: Product, quantity?: number) => boolean;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextType | undefined>(undefined);

const STORAGE_KEY = "zoot-cart";

export function CartProvider({
  children,
  catalogue = products,
}: {
  children: ReactNode;
  catalogue?: Product[];
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);

          setLines(normalizeStoredCart(parsed, catalogue));
        }
      } catch {
        setLines([]);
      }
      setIsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [catalogue]);

  useEffect(() => {
    if (isReady) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    }
  }, [lines, isReady]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2500);
  }, []);

  const addItem = useCallback(
    (product: Product, quantity = 1) => {
      if (!product || product.stock < 1 || quantity < 1) {
        showToast("Sorry, this product is unavailable.");
        return false;
      }

      setLines((current) => {
        const existing = current.find(
          (line) => line.product.id === product.id
        );

        if (existing) {
          return current.map((line) =>
            line.product.id === product.id
              ? {
                  ...line,
                  quantity: Math.min(
                    line.quantity + quantity,
                    product.stock
                  ),
                }
              : line
          );
        }

        return [
          ...current,
          {
            product,
            quantity: Math.min(quantity, product.stock),
          },
        ];
      });

      showToast("Product added to cart successfully!");
      return true;
    },
    [showToast]
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      const line = lines.find((item) => item.product.id === productId);
      if (!line) return;

      if (quantity < 1) {
        setLines((current) =>
          current.filter((line) => line.product.id !== productId)
        );
        return;
      }

      setLines((current) =>
        current.map((line) =>
          line.product.id === productId
            ? {
                ...line,
                quantity: Math.min(quantity, line.product.stock),
              }
            : line
        )
      );
    },
    [lines]
  );

  const removeItem = useCallback((productId: string) => {
    setLines((current) =>
      current.filter((line) => line.product.id !== productId)
    );
  }, []);

  const clearCart = useCallback(() => {
    setLines([]);
  }, []);

  const itemCount = useMemo(
    () => lines.reduce((total, line) => total + line.quantity, 0),
    [lines]
  );

  const subtotal = useMemo(
    () =>
      lines.reduce((total, line) => total + line.product.price * line.quantity, 0),
    [lines]
  );

  const value = useMemo(
    () => ({
      lines,
      itemCount,
      subtotal,
      isReady,
      toast,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      lines,
      itemCount,
      subtotal,
      isReady,
      toast,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    ]
  );

  return (
    <CartContext.Provider value={value}>
      {children}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 top-24 z-[100] flex items-center gap-3 border border-[#d8b66a]/30 bg-[#1b1916] px-5 py-4 text-sm text-[#ead6a5] shadow-2xl"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#d8b66a] text-xs font-bold text-black">
            ✓
          </span>
          {toast}
        </div>
      )}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error("useCart must be used inside CartProvider");
  }

  return context;
}
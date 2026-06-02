import axios from "axios";
import { useEffect, useState } from "react";

export type Product = {
  id: string;
  name: string;
  stock: number;
};

const api = axios.create({
  baseURL: "http://localhost:3001",
  timeout: 10000,
});

export const useInventory = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProducts = async (signal?: AbortSignal) => {
    try {
      const response = await api.get<Product[]>("/products", { signal });
      setProducts(response.data);
      setError(null);
    } catch (error) {
      if (axios.isCancel(error)) {
        return;
      }

      setError("Unable to refresh stock right now.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchProducts(controller.signal);

    const interval = window.setInterval(() => {
      void fetchProducts();
    }, 5000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  return {
    error,
    loading,
    products,
    refetch: fetchProducts,
  };
};

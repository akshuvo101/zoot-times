import { isSupabaseConfigured, publicRequest, SupabaseRequestError } from "@/lib/supabase/public";

export type CategorySlug = string;

export type Product = {
  id: string;
  slug: string;
  name: string;
  category: CategorySlug;
  categoryLabel: string;
  description: string;
  fullDescription: string;
  price: number;
  compareAtPrice?: number;
  tag?: "Featured" | "Best Seller" | "New";
  isFeatured: boolean;
  image: string;
  images: [string, string, string];
  stock: number;
  isDemo?: boolean;
};

export type Category = {
  slug: string;
  name: string;
  shortName: string;
  subtitle: string;
  image: string;
  isDemo?: boolean;
};

const image = (id: string, width = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`;

export const products: Product[] = [
  {
    id: "watch-001",
    slug: "classic-timepiece",
    name: "Classic Timepiece",
    category: "watches",
    categoryLabel: "Watches",
    description: "A versatile everyday timepiece with a clean, timeless profile.",
    fullDescription: "A considered finishing touch for everyday looks and special occasions. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.",
    price: 2490,
    compareAtPrice: 2990,
    tag: "Best Seller",
    isFeatured: false,
    image: image("photo-1523275335684-37898b6baf30", 1000),
    images: [
      image("photo-1523275335684-37898b6baf30"),
      image("photo-1524805444758-089113d48a6d"),
      image("photo-1524592094714-0f0654e20314")
    ],
    stock: 12
  },
  {
    id: "perfume-001",
    slug: "signature-essence",
    name: "Signature Essence",
    category: "perfumes",
    categoryLabel: "Perfumes",
    description: "A fragrance selection for everyday moments and thoughtful gifting.",
    fullDescription: "A versatile fragrance concept to accompany your daily routine or a thoughtful gift. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.",
    price: 1850,
    tag: "Featured",
    isFeatured: true,
    image: image("photo-1594035910387-fea47794261f", 1000),
    images: [
      image("photo-1594035910387-fea47794261f"),
      image("photo-1541643600914-78b084683601"),
      image("photo-1592945403244-b3fbafd7f539")
    ],
    stock: 8
  },
  {
    id: "jewelry-001",
    slug: "golden-elegance",
    name: "Golden Elegance",
    category: "jewelry",
    categoryLabel: "Modern Jewelry",
    description: "A modern accessory selected to complement your personal style.",
    fullDescription: "A refined accessory concept that adds a considered detail to everyday style. This sample listing is for demonstration; please confirm materials, care instructions, availability and final price with Zoot Times before ordering.",
    price: 1290,
    tag: "New",
    isFeatured: false,
    image: image("photo-1611652022419-a9419f74343d", 1000),
    images: [
      image("photo-1611652022419-a9419f74343d"),
      image("photo-1617038220319-276d3cfab638"),
      image("photo-1630019852942-f89202989a59")
    ],
    stock: 15
  },
  {
    id: "watch-002",
    slug: "minimalist-watch",
    name: "Minimalist Watch",
    category: "watches",
    categoryLabel: "Watches",
    description: "A minimalist watch concept for a refined everyday look.",
    fullDescription: "A pared-back timepiece concept designed to sit comfortably alongside a range of personal styles. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.",
    price: 2150,
    tag: "Featured",
    isFeatured: true,
    image: image("photo-1524805444758-089113d48a6d", 1000),
    images: [
      image("photo-1524805444758-089113d48a6d"),
      image("photo-1523275335684-37898b6baf30"),
      image("photo-1533139502658-0198f920d8e8")
    ],
    stock: 5
  },
  {
    id: "perfume-002",
    slug: "amber-noir",
    name: "Amber Noir",
    category: "perfumes",
    categoryLabel: "Perfumes",
    description: "A warm, expressive fragrance concept for day-to-evening wear.",
    fullDescription: "An atmospheric fragrance concept imagined for a personal collection and considered gifting. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.",
    price: 2190,
    tag: "Best Seller",
    isFeatured: false,
    image: image("photo-1541643600914-78b084683601", 1000),
    images: [
      image("photo-1541643600914-78b084683601"),
      image("photo-1594035910387-fea47794261f"),
      image("photo-1592945403244-b3fbafd7f539")
    ],
    stock: 7
  },
  {
    id: "jewelry-002",
    slug: "sculpted-hoops",
    name: "Sculpted Hoops",
    category: "jewelry",
    categoryLabel: "Modern Jewelry",
    description: "A sculptural jewelry silhouette with a quietly polished feel.",
    fullDescription: "A modern jewelry concept with a distinctive shape that works for everyday styling or a more dressed-up look. This sample listing is for demonstration; please confirm materials, care instructions, availability and final price with Zoot Times before ordering.",
    price: 1590,
    tag: "Featured",
    isFeatured: true,
    image: image("photo-1617038220319-276d3cfab638", 1000),
    images: [
      image("photo-1617038220319-276d3cfab638"),
      image("photo-1611652022419-a9419f74343d"),
      image("photo-1630019852942-f89202989a59")
    ],
    stock: 10
  },
  {
    id: "watch-003",
    slug: "midnight-chronograph",
    name: "Midnight Chronograph",
    category: "watches",
    categoryLabel: "Watches",
    description: "A confident dark-dial watch concept with a versatile profile.",
    fullDescription: "A bold, dark-dial timepiece concept for those who prefer a more defined accessory. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.",
    price: 3290,
    tag: "New",
    isFeatured: false,
    image: image("photo-1533139502658-0198f920d8e8", 1000),
    images: [
      image("photo-1533139502658-0198f920d8e8"),
      image("photo-1524592094714-0f0654e20314"),
      image("photo-1523275335684-37898b6baf30")
    ],
    stock: 6
  },
  {
    id: "perfume-003",
    slug: "botanical-mist",
    name: "Botanical Mist",
    category: "perfumes",
    categoryLabel: "Perfumes",
    description: "A light fragrance concept inspired by fresh, botanical notes.",
    fullDescription: "A fresh fragrance concept for those drawn to a lighter, botanical character. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.",
    price: 1690,
    tag: "New",
    isFeatured: false,
    image: image("photo-1592945403244-b3fbafd7f539", 1000),
    images: [
      image("photo-1592945403244-b3fbafd7f539"),
      image("photo-1594035910387-fea47794261f"),
      image("photo-1541643600914-78b084683601")
    ],
    stock: 11
  },
  {
    id: "jewelry-003",
    slug: "modern-pendant",
    name: "Modern Pendant",
    category: "jewelry",
    categoryLabel: "Modern Jewelry",
    description: "A clean pendant design concept for effortless layering.",
    fullDescription: "A simple pendant concept designed to complement layered looks or stand on its own. This sample listing is for demonstration; please confirm materials, chain length, care instructions, availability and final price with Zoot Times before ordering.",
    price: 1890,
    tag: "Best Seller",
    isFeatured: false,
    image: image("photo-1630019852942-f89202989a59", 1000),
    images: [
      image("photo-1630019852942-f89202989a59"),
      image("photo-1611652022419-a9419f74343d"),
      image("photo-1617038220319-276d3cfab638")
    ],
    stock: 9
  }
];

export const categories: Category[] = [
  { slug: "watches", name: "Timeless Watches", shortName: "Watches", subtitle: "Make every second count.", image: image("photo-1523170335258-f5ed11844a49", 1600) },
  { slug: "perfumes", name: "Signature Fragrances", shortName: "Perfumes", subtitle: "A scent that defines you.", image: image("photo-1541643600914-78b084683601", 1000) },
  { slug: "jewelry", name: "Modern Jewelry", shortName: "Jewelry", subtitle: "Details that make a difference.", image: image("photo-1611652022419-a9419f74343d", 1000) }
] as const;

type ProductRecord = Omit<Product, "categoryLabel" | "fullDescription" | "images" | "compareAtPrice" | "isFeatured"> & {
  category: { slug: string; short_name: string; image: string } | { slug: string; short_name: string; image: string }[];
  full_description: string;
  compare_at_price: number | null;
  is_featured: boolean;
  gallery_images?: string[];
};
type LegacyProductRecord = Omit<ProductRecord, "is_featured">;

type CategoryRecord = {
  slug: string;
  name: string;
  short_name: string;
  subtitle: string;
  image: string;
};

export async function getCategories(): Promise<Category[]> {
  if (!isSupabaseConfigured()) return categories.map((category) => ({ ...category, isDemo: true }));

  try {
    const records = await publicRequest<CategoryRecord[]>(
      "categories?select=slug,name,short_name,subtitle,image&active=eq.true&order=sort_order.asc,name.asc"
    );
    return records.map(({ short_name, ...category }) => ({
      ...category,
      shortName: short_name,
      image: category.image || categories.find((item) => item.slug === category.slug)?.image || categories[0].image,
    }));
  } catch (error) {
    if (error instanceof SupabaseRequestError && error.code === "PGRST205") {
      return categories.map((category) => ({ ...category, isDemo: true }));
    }
    throw error;
  }
}

export async function getProducts(): Promise<Product[]> {
  if (!isSupabaseConfigured()) return products.map((product) => ({ ...product, isDemo: true }));

  try {
    const productFields = "id,slug,name,category,description,full_description,price,compare_at_price,tag";
    const productRelations = "image,stock,category:categories!inner(slug,short_name,image)";
    const filters = "&active=eq.true&category.active=eq.true&order=created_at.desc";
    const query = `products?select=${productFields},is_featured,gallery_images,${productRelations}${filters}`;
    let records: ProductRecord[];
    try {
      records = await publicRequest<ProductRecord[]>(query);
    } catch (error) {
      if (!(error instanceof SupabaseRequestError) || !["42703", "PGRST204"].includes(error.code ?? "")) throw error;
      try {
        records = await publicRequest<ProductRecord[]>(`products?select=${productFields},is_featured,${productRelations}${filters}`);
      } catch (featuredError) {
        if (!(featuredError instanceof SupabaseRequestError) || !["42703", "PGRST204"].includes(featuredError.code ?? "")) throw featuredError;
        const legacyRecords = await publicRequest<LegacyProductRecord[]>(`products?select=${productFields},${productRelations}${filters}`);
        records = legacyRecords.map((record) => ({ ...record, is_featured: record.tag === "Featured" }));
      }
    }
    return records.map((record) => {
      const category = Array.isArray(record.category) ? record.category[0] : record.category;
      const productImage = record.image || category.image || categories[0].image;
      const additionalImages = (record.gallery_images ?? []).filter((url): url is string => typeof url === "string" && url.startsWith("https://"));
      const secondImage = additionalImages[0] ?? productImage;
      const thirdImage = additionalImages[1] ?? secondImage;
      return {
        id: record.id,
        slug: record.slug,
        name: record.name,
        category: category.slug,
        categoryLabel: category.short_name,
        description: record.description,
        fullDescription: record.full_description,
        price: Number(record.price),
        ...(record.compare_at_price ? { compareAtPrice: Number(record.compare_at_price) } : {}),
        ...(record.tag ? { tag: record.tag } : {}),
        isFeatured: record.is_featured,
        image: productImage,
        images: [productImage, secondImage, thirdImage],
        stock: record.stock,
      };
    });
  } catch (error) {
    if (error instanceof SupabaseRequestError && (error.code === "PGRST205" || error.code === "PGRST200")) {
      return products.map((product) => ({ ...product, isDemo: true }));
    }
    throw error;
  }
}

import { Injectable, Logger, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BusinessException } from '../../common/exceptions/business.exception';
import { PartnerVisibilityService } from './partner-visibility.service';

export interface ProductDto {
  id: string;
  sku?: string;
  name: string;
  description?: string;
  type?: string;
  category?: string;
  unit?: string;
  stock?: number;
  price: number | string;
  tax_rate_id?: string;
  tax_rate?: number;
  tax_rates?: {
    id: string;
    name: string;
    rate: string;
  };
  unit_usaha_id?: number;
  partner_id?: number | string | null;
  image_url?: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface CreateOrderPayload {
  customer_id: number;
  source: string;
  items: { product_id: string; qty: number }[];
}

export interface CreateM4CheckoutPayload {
  partner_id: string;
  customer_name: string;
  customer_phone: string;
  shipping_address: string;
  items: { product_service_id: string; quantity: number }[];
}

export interface OrderResponseDto {
  id?: number | string;
  order_no?: string;
  invoice_no?: string;
  invoice_id?: string | number;
  tracking_code?: string;
  status?: string;
  invoice_status?: string;
  order_status?: string | null;
  total_amount: number;
  [key: string]: any;
}

export interface M4TrackingResponseDto {
  tracking_code: string;
  invoice_no?: string;
  invoice_status?: string;
  order_no?: string | null;
  order_status?: string | null;
  total_amount?: number;
  [key: string]: any;
}

export interface M4PaymentResponseDto {
  payment_id?: number | string;
  invoice_id?: number | string;
  provider?: string;
  amount?: number;
  status?: string;
  snap_token: string;
  redirect_url: string;
  [key: string]: any;
}

export interface M4ServiceRequestPayload {
  partner_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string | null;
  product_service_id?: string | null;
  title: string;
  notes?: string | null;
}

@Injectable()
export class M4Service {
  private readonly logger = new Logger(M4Service.name);
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private readonly cacheTtlMs = 60_000; // Cache produk M4 selama 60 detik di memori
  private productsCache: { data: ProductDto[]; expiresAt: number } | null = null;
  private inFlightProducts: Promise<ProductDto[]> | null = null;

  // Fallback mock products jika server M4 belum online
  private readonly mockProducts: ProductDto[] = [
    {
      id: '31',
      sku: 'PRD-BNNR-031',
      name: 'Cetak Banner Vinyl Frontlite 280gr',
      type: 'PRODUCT',
      category: 'Percetakan',
      unit_usaha_id: 1,
      unit: 'Meter',
      stock: 100,
      price: 25000,
      tax_rate: 11,
      description: 'Cetak banner spanduk per meter persegi outdoor',
      is_active: true,
    },
    {
      id: '32',
      sku: 'PRD-KAOS-032',
      name: 'Kaos Sablon DTF Katun Combed 30s',
      type: 'PRODUCT',
      category: 'Konveksi',
      unit_usaha_id: 1,
      unit: 'Pcs',
      stock: 50,
      price: 65000,
      tax_rate: 11,
      description: 'Kaos custom sablon full colour bahan adem',
      is_active: true,
    },
    {
      id: '40',
      sku: 'PRD-CATR-040',
      name: 'Paket Nasi Kotak Ayam Bakar Madu',
      type: 'PRODUCT',
      category: 'Catering',
      unit_usaha_id: 2,
      unit: 'Box',
      stock: 200,
      price: 30000,
      tax_rate: 11,
      description: 'Nasi kotak lengkap dengan lalapan, sambal, dan buah',
      is_active: true,
    },
    {
      id: '41',
      sku: 'PRD-BAKR-041',
      name: 'Roti Manis Aneka Rasa (Box isi 6)',
      type: 'PRODUCT',
      category: 'Bakery',
      unit_usaha_id: 2,
      unit: 'Box',
      stock: 80,
      price: 45000,
      tax_rate: 11,
      description: 'Roti cokelat, keju, srikaya, dan abon sapi',
      is_active: true,
    },
    {
      id: '50',
      sku: 'SRV-WEB-050',
      name: 'Jasa Pembuatan Landing Page Company Profile',
      type: 'SERVICE',
      category: 'IT Service',
      unit_usaha_id: 3,
      unit: 'Paket',
      price: 1500000,
      tax_rate: 11,
      description: 'Website responsif modern include hosting & domain 1 tahun',
      is_active: true,
    },
    {
      id: '60',
      sku: 'AST-TRNS-060',
      name: 'Sewa Mobil HiAce Commuter 15 Seat + Driver',
      type: 'SERVICE',
      category: 'Transport',
      unit_usaha_id: 4,
      unit: 'Hari',
      price: 1200000,
      tax_rate: 11,
      description: 'Sewa kendaraan harian include sopir dalam kota',
      is_active: true,
    },
  ];

  constructor(
    private readonly configService: ConfigService,
    private readonly partnerVisibility: PartnerVisibilityService,
  ) {
    this.baseUrl =
      this.configService.get<string>('M4_BASE_URL') ||
      'https://araya-business-hub-m4.vercel.app/api/m4/v1';
    this.serviceKey =
      this.configService.get<string>('M4_SERVICE_KEY') || 'araya-m4-service-key-2026';
  }

  /**
   * Menghapus cache produk di memori (dipanggil saat event penangguhan/aktivasi partner M3)
   */
  invalidateCache(): void {
    this.productsCache = null;
    this.inFlightProducts = null;
  }

  private extractProductPartnerId(product: ProductDto): number | null {
    const raw = product.partner_id ?? product.partner?.id;
    if (raw === undefined || raw === null || raw === '') return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }

  private applyFilters(
    items: ProductDto[],
    suspendedPartnerIds: Set<number>,
    query?: { q?: string; unit_usaha_id?: number },
  ): ProductDto[] {
    let results = items.filter((p) => {
      if (p.is_active === false) return false;
      const partnerId = this.extractProductPartnerId(p);
      if (partnerId !== null && suspendedPartnerIds.has(partnerId)) {
        return false;
      }
      return true;
    });

    if (query?.unit_usaha_id !== undefined && query?.unit_usaha_id !== null) {
      results = results.filter(
        (p) =>
          p.unit_usaha_id !== undefined &&
          p.unit_usaha_id !== null &&
          Number(p.unit_usaha_id) === Number(query.unit_usaha_id),
      );
    }

    if (query?.q && query.q.trim() !== '') {
      const keyword = query.q.trim().toLowerCase();
      results = results.filter(
        (p) =>
          (p.name && p.name.toLowerCase().includes(keyword)) ||
          (p.category && p.category.toLowerCase().includes(keyword)) ||
          (p.sku && p.sku.toLowerCase().includes(keyword)) ||
          (p.type && p.type.toLowerCase().includes(keyword)) ||
          (p.description && p.description.toLowerCase().includes(keyword)),
      );
    }

    return results;
  }

  private async fetchAllActiveProductsFromM4(): Promise<ProductDto[]> {
    const now = Date.now();

    // 1. Jika cache masih segar, langsung kembalikan dari memori (< 1ms)
    if (this.productsCache && this.productsCache.expiresAt > now) {
      return this.productsCache.data;
    }

    // 2. Deduplikasi: jika sudah ada request ke M4 yang sedang berjalan (mis. reload 2x bersamaan), ikut tunggu Promise yang sama
    if (this.inFlightProducts) {
      return this.inFlightProducts;
    }

    this.inFlightProducts = (async () => {
      if (this.baseUrl) {
        try {
          const url = new URL(`${this.baseUrl}/products`);
          url.searchParams.set('limit', '100');

          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (this.serviceKey) {
            headers['X-Service-Key'] = this.serviceKey;
          }

          const response = await fetch(url.toString(), {
            headers,
            signal: AbortSignal.timeout(6000),
          });

          if (response.ok) {
            const result = await response.json();
            const firstPageItems: ProductDto[] = Array.isArray(result) ? result : result.data || [];
            const allItems: ProductDto[] = [...firstPageItems];

            const totalPages = Number(result?.meta?.totalPages ?? result?.meta?.total_pages ?? 1);
            if (totalPages > 1) {
              const pagePromises: Promise<ProductDto[]>[] = [];
              for (let p = 2; p <= totalPages; p++) {
                const pageUrl = new URL(`${this.baseUrl}/products`);
                pageUrl.searchParams.set('limit', '100');
                pageUrl.searchParams.set('page', String(p));
                pagePromises.push(
                  fetch(pageUrl.toString(), {
                    headers,
                    signal: AbortSignal.timeout(6000),
                  })
                    .then((r) => (r.ok ? r.json() : null))
                    .then((j) => (Array.isArray(j) ? j : j?.data || []))
                    .catch(() => []),
                );
              }
              const extraPages = await Promise.all(pagePromises);
              for (const pageItems of extraPages) {
                allItems.push(...pageItems);
              }
            }

            this.productsCache = {
              data: allItems,
              expiresAt: Date.now() + this.cacheTtlMs,
            };
            return allItems;
          } else {
            const errRes = await response.json().catch(() => null);
            this.logger.warn(
              `M4 API merespons status ${response.status}: ${errRes?.error?.message || response.statusText}. Menggunakan fallback data.`,
            );
          }
        } catch (err: any) {
          this.logger.warn(
            `Gagal memanggil M4 API (${this.baseUrl}): ${err?.message || err}. Menggunakan fallback data.`,
          );
        }
      }

      // 3. Jika M4 timeout/error tetapi masih punya cache lama yang valid, pakai cache lama dulu
      if (this.productsCache) {
        return this.productsCache.data;
      }

      return this.mockProducts;
    })();

    try {
      return await this.inFlightProducts;
    } finally {
      this.inFlightProducts = null;
    }
  }

  async getActiveProducts(query?: { q?: string; unit_usaha_id?: number }): Promise<ProductDto[]> {
    const [allProducts, suspendedPartnerIds] = await Promise.all([
      this.fetchAllActiveProductsFromM4(),
      this.partnerVisibility.getSuspendedPartnerIds(),
    ]);
    return this.applyFilters(allProducts, suspendedPartnerIds, query);
  }

  async getProductById(productId: string): Promise<ProductDto | null> {
    const products = await this.getActiveProducts();
    const cached = products.find((p) => String(p.id) === String(productId));
    if (cached) return cached;

    // Fallback langsung ke GET /api/m4/v1/products/:id jika produk baru ditambahkan di M4
    if (this.baseUrl) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (this.serviceKey) {
          headers['X-Service-Key'] = this.serviceKey;
        }

        const response = await fetch(
          `${this.baseUrl}/products/${encodeURIComponent(String(productId))}`,
          {
            headers,
            signal: AbortSignal.timeout(6000),
          },
        );

        if (response.ok) {
          const result = await response.json();
          const item: ProductDto | null = result?.data || (result?.id ? result : null);
          if (!item || item.is_active === false) return null;

          const partnerId = this.extractProductPartnerId(item);
          if (partnerId !== null && (await this.partnerVisibility.isPartnerSuspended(partnerId))) {
            return null;
          }
          return item;
        }
      } catch (err: any) {
        this.logger.warn(
          `Gagal mengambil detail produk ${productId} dari M4: ${err?.message || err}`,
        );
      }
    }

    return null;
  }

  /**
   * Mengecek apakah salah satu product_id dalam daftar milik partner yang ditangguhkan
   */
  async hasSuspendedPartnerProduct(productIds: string[]): Promise<boolean> {
    const suspendedPartnerIds = await this.partnerVisibility.getSuspendedPartnerIds();
    if (suspendedPartnerIds.size === 0 || productIds.length === 0) {
      return false;
    }

    const rawProducts = await this.fetchAllActiveProductsFromM4();
    const idSet = new Set(productIds.map((id) => String(id)));

    return rawProducts.some((p) => {
      if (!idSet.has(String(p.id))) return false;
      const partnerId = this.extractProductPartnerId(p);
      return partnerId !== null && suspendedPartnerIds.has(partnerId);
    });
  }

  private buildServiceKeyHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.serviceKey) {
      headers['X-Service-Key'] = this.serviceKey;
    }
    return headers;
  }

  /**
   * Checkout produk Guest dari Modul 5 ke Modul 4 (API M4 terbaru)
   * POST /api/m4/v1/checkouts (Auth: X-Service-Key)
   * Menghasilkan Invoice + Order + tracking_code (8 digit angka)
   */
  async createCheckoutFromM5(payload: CreateM4CheckoutPayload): Promise<OrderResponseDto> {
    if (!payload.items || payload.items.length === 0) {
      throw new BusinessException(
        'ITEMS_EMPTY',
        'Keranjang masih kosong',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    if (this.baseUrl) {
      try {
        const response = await fetch(`${this.baseUrl}/checkouts`, {
          method: 'POST',
          headers: this.buildServiceKeyHeaders(),
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        });

        const resData = await response.json().catch(() => null);

        if (!response.ok) {
          const errCode = resData?.error?.code || 'CHECKOUT_FAILED';
          const errMsg = resData?.error?.message || 'Gagal memproses checkout di Modul M4';
          const errFields = resData?.error?.fields || undefined;
          throw new BusinessException(errCode, errMsg, response.status, errFields);
        }

        return resData?.data ?? resData;
      } catch (err: any) {
        if (err instanceof BusinessException) throw err;
        this.logger.warn(
          `Koneksi M4 POST /checkouts gagal, membuat simulasi lokal: ${err?.message || err}`,
        );
      }
    }

    // Fallback simulasi jika server M4 sedang offline/timeout
    const availableProducts = await this.getActiveProducts();
    const trackingCode = String(Math.floor(10000000 + Math.random() * 90000000));
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const seq = Math.floor(1000 + Math.random() * 9000);
    const totalAmount = payload.items.reduce((acc, item) => {
      const prod = availableProducts.find((p) => String(p.id) === String(item.product_service_id));
      return acc + (prod ? Number(prod.price) * item.quantity : 50000 * item.quantity);
    }, 0);

    return {
      id: Math.floor(100 + Math.random() * 900),
      order_no: `ORD-${datePart}-${seq}`,
      invoice_no: `INV-${datePart}-${seq}`,
      tracking_code: trackingCode,
      status: 'baru',
      invoice_status: 'belum_lunas',
      total_amount: totalAmount,
    };
  }

  /**
   * Lacak status tagihan & pesanan di M4 berdasarkan kode lacak 8 digit angka
   * GET /api/m4/v1/track/{kode} (Auth: X-Service-Key)
   */
  async trackOrderByCode(kode: string): Promise<M4TrackingResponseDto> {
    const cleanCode = String(kode || '').trim();
    if (!/^\d{8}$/.test(cleanCode)) {
      throw new BusinessException(
        'VALIDATION_ERROR',
        'Kode lacak harus berupa 8 digit angka.',
        HttpStatus.BAD_REQUEST,
        { kode: 'Masukkan kode lacak 8 digit angka yang valid.' },
      );
    }

    try {
      const response = await fetch(`${this.baseUrl}/track/${encodeURIComponent(cleanCode)}`, {
        method: 'GET',
        headers: this.buildServiceKeyHeaders(),
        signal: AbortSignal.timeout(10000),
      });

      const resData = await response.json().catch(() => null);

      if (!response.ok) {
        const errCode = resData?.error?.code || 'TRACKING_FAILED';
        const errMsg = resData?.error?.message || 'Gagal melacak status pesanan di Modul M4';
        const errFields = resData?.error?.fields || undefined;
        throw new BusinessException(errCode, errMsg, response.status, errFields);
      }

      return resData?.data ?? resData;
    } catch (err: any) {
      if (err instanceof BusinessException) throw err;
      this.logger.error(`Gagal menghubungi M4 GET /track/${cleanCode}: ${err?.message || err}`);
      throw new BusinessException(
        'M4_UNAVAILABLE',
        'Layanan pelacakan Modul M4 sedang tidak dapat dihubungi',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /**
   * Buat sesi pembayaran Midtrans Snap via kode lacak 8 digit (Guest M5 -> M4)
   * POST /api/m4/v1/track/{kode}/payments (Auth: X-Service-Key)
   */
  async createPaymentByTrackingCode(kode: string): Promise<M4PaymentResponseDto> {
    const cleanCode = String(kode || '').trim();
    if (!/^\d{8}$/.test(cleanCode)) {
      throw new BusinessException(
        'VALIDATION_ERROR',
        'Kode lacak harus berupa 8 digit angka.',
        HttpStatus.BAD_REQUEST,
        { kode: 'Masukkan kode lacak 8 digit angka yang valid.' },
      );
    }

    try {
      const response = await fetch(
        `${this.baseUrl}/track/${encodeURIComponent(cleanCode)}/payments`,
        {
          method: 'POST',
          headers: this.buildServiceKeyHeaders(),
          signal: AbortSignal.timeout(12000),
        },
      );

      const resData = await response.json().catch(() => null);

      if (!response.ok) {
        const errCode = resData?.error?.code || 'PAYMENT_INIT_FAILED';
        const errMsg =
          resData?.error?.message || 'Gagal membuat sesi pembayaran Midtrans di Modul M4';
        const errFields = resData?.error?.fields || undefined;
        throw new BusinessException(errCode, errMsg, response.status, errFields);
      }

      return resData?.data ?? resData;
    } catch (err: any) {
      if (err instanceof BusinessException) throw err;
      this.logger.error(
        `Gagal menghubungi M4 POST /track/${cleanCode}/payments: ${err?.message || err}`,
      );
      throw new BusinessException(
        'M4_UNAVAILABLE',
        'Layanan pembayaran Modul M4 sedang tidak dapat dihubungi',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /**
   * Meneruskan permintaan jasa dari Modul 5 ke Modul 4 (M4-US3)
   * POST /api/m4/v1/service-requests (Auth: X-Service-Key)
   */
  async forwardServiceRequestToM4(payload: M4ServiceRequestPayload): Promise<any | null> {
    if (!this.baseUrl) return null;

    try {
      const response = await fetch(`${this.baseUrl}/service-requests`, {
        method: 'POST',
        headers: this.buildServiceKeyHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });

      const resData = await response.json().catch(() => null);
      if (response.ok) {
        return resData?.data ?? resData;
      }

      this.logger.warn(
        `M4 POST /service-requests merespons ${response.status}: ${resData?.error?.message || response.statusText}`,
      );
      return null;
    } catch (err: any) {
      this.logger.warn(`Gagal meneruskan service-request ke M4: ${err?.message || err}`);
      return null;
    }
  }

  /**
   * Kontrak K-04 (kompatibilitas lama): Membuat Order dari keranjang (M5 -> M4)
   * POST /api/m4/v1/orders
   */
  async createOrderFromCart(
    payload: CreateOrderPayload,
    authHeader?: string,
  ): Promise<OrderResponseDto> {
    if (!payload.items || payload.items.length === 0) {
      throw new BusinessException('ITEMS_EMPTY', 'items kosong', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    if (this.baseUrl) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (authHeader) {
          headers['Authorization'] = authHeader;
        } else if (this.serviceKey) {
          headers['X-Service-Key'] = this.serviceKey;
        }

        const response = await fetch(`${this.baseUrl}/orders`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        const resData = await response.json();

        if (!response.ok) {
          const errCode = resData?.error?.code || 'ORDER_CREATION_FAILED';
          const errMsg = resData?.error?.message || 'Gagal membuat pesanan di Modul M4';
          throw new BusinessException(errCode, errMsg, response.status);
        }

        return resData.data;
      } catch (err: any) {
        if (err instanceof BusinessException) throw err;
        this.logger.warn(`Koneksi M4 gagal, membuat order mock lokal: ${err?.message || err}`);
      }
    }

    // Fallback simulasi respons sukses K-04 jika M4 POST /orders belum aktif/offline
    const availableProducts = await this.getActiveProducts();
    const orderNumber = `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const totalAmount = payload.items.reduce((acc, item) => {
      const prod = availableProducts.find((p) => String(p.id) === String(item.product_id));
      return acc + (prod ? Number(prod.price) * item.qty : 50000 * item.qty);
    }, 0);

    return {
      id: Math.floor(100 + Math.random() * 900),
      order_no: orderNumber,
      status: 'baru',
      total_amount: totalAmount,
    };
  }

  /**
   * Mengambil status/detail order dari M4 berdasarkan order_no atau id
   */
  async getOrderByNumber(orderNo: string): Promise<any | null> {
    if (this.baseUrl) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (this.serviceKey) {
          headers['X-Service-Key'] = this.serviceKey;
        }

        const response = await fetch(`${this.baseUrl}/orders/${encodeURIComponent(orderNo)}`, {
          headers,
        });

        if (response.ok) {
          const res = await response.json();
          return res.data || res;
        }
      } catch (err: any) {
        this.logger.warn(`Gagal mengambil order ${orderNo} dari M4: ${err?.message || err}`);
      }
    }
    return null;
  }
}

import { Injectable, HttpStatus, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { M4Service } from '../integrations/m4.service';
import { BusinessException } from '../../common/exceptions/business.exception';
import { AddToCartDto } from './dto/add-to-cart.dto';
import { CheckoutDto } from './dto/checkout.dto';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly m4Service: M4Service,
  ) {}

  private async getOrCreateCart(customerId: number) {
    let cart = await this.prisma.cart.findUnique({
      where: { customer_id: customerId },
      include: { items: true },
    });

    if (!cart) {
      cart = await this.prisma.cart.create({
        data: { customer_id: customerId },
        include: { items: true },
      });
    }

    return cart;
  }

  /**
   * Mengambil isi keranjang belanja beserta rincian produk dari Modul M4
   */
  async getCart(customerId: number) {
    const cart = await this.getOrCreateCart(customerId);

    // Jika keranjang kosong, tidak perlu memanggil API Modul M4
    if (!cart.items || cart.items.length === 0) {
      return {
        cart_id: cart.id,
        customer_id: customerId,
        items: [],
        badge_count: 0,
        total_items: 0,
        total_amount: 0,
      };
    }

    // Ambil detail produk dari M4 (menggunakan in-memory cache M4Service)
    const products = await this.m4Service.getActiveProducts();
    const productMap = new Map(products.map((p) => [String(p.id), p]));

    let totalAmount = 0;
    let badgeCount = 0;

    const items = cart.items.map((item) => {
      const product = productMap.get(String(item.product_id));
      const unitPrice = product ? Number(product.price) || 0 : 0;
      const subtotal = unitPrice * item.qty;

      totalAmount += subtotal;
      badgeCount += item.qty;

      return {
        id: item.id,
        product_id: item.product_id,
        product_name: product ? product.name : `Produk #${item.product_id}`,
        unit_price: unitPrice,
        qty: item.qty,
        subtotal,
        is_active: product ? product.is_active : false,
      };
    });

    return {
      cart_id: cart.id,
      customer_id: customerId,
      items,
      badge_count: badgeCount,
      total_items: cart.items.length,
      total_amount: totalAmount,
    };
  }

  /**
   * M5-US3: Menambahkan produk ke keranjang
   * AC 1: Item tersimpan & badge bertambah
   * AC 2: Bila produk sudah ada di keranjang, qty bertambah (bukan entri baru)
   */
  async addItem(customerId: number, dto: AddToCartDto) {
    const qtyToAdd = dto.qty && dto.qty > 0 ? dto.qty : 1;

    // Cek apakah produk aktif di M4
    const product = await this.m4Service.getProductById(dto.product_id);
    if (!product || !product.is_active) {
      throw new BusinessException('PRODUCT_INACTIVE', 'Ada produk yang sudah tidak aktif', HttpStatus.CONFLICT);
    }

    const cart = await this.getOrCreateCart(customerId);

    // Cek apakah item sudah ada di keranjang
    const existingItem = await this.prisma.cartItem.findUnique({
      where: {
        cart_id_product_id: {
          cart_id: cart.id,
          product_id: dto.product_id,
        },
      },
    });

    if (existingItem) {
      // AC 2: Tambah kuantitas pada entri yang sudah ada
      await this.prisma.cartItem.update({
        where: { id: existingItem.id },
        data: { qty: existingItem.qty + qtyToAdd },
      });
    } else {
      // AC 1: Buat entri baru di keranjang
      await this.prisma.cartItem.create({
        data: {
          cart_id: cart.id,
          product_id: dto.product_id,
          qty: qtyToAdd,
        },
      });
    }

    // Kembalikan status keranjang terupdate beserta total badge
    return this.getCart(customerId);
  }

  /**
   * Mengubah jumlah kuantitas item dalam keranjang
   */
  async updateItemQty(customerId: number, itemId: number, qty: number) {
    const cart = await this.getOrCreateCart(customerId);
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart_id: cart.id },
    });

    if (!item) {
      throw new NotFoundException(`Item keranjang #${itemId} tidak ditemukan`);
    }

    await this.prisma.cartItem.update({
      where: { id: itemId },
      data: { qty },
    });

    return this.getCart(customerId);
  }

  /**
   * Menghapus 1 item dari keranjang
   */
  async removeItem(customerId: number, itemId: number) {
    const cart = await this.getOrCreateCart(customerId);
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart_id: cart.id },
    });

    if (!item) {
      throw new NotFoundException(`Item keranjang #${itemId} tidak ditemukan`);
    }

    await this.prisma.cartItem.delete({
      where: { id: itemId },
    });

    return this.getCart(customerId);
  }

  /**
   * Mengosongkan seluruh keranjang
   */
  async clearCart(customerId: number) {
    const cart = await this.getOrCreateCart(customerId);
    await this.prisma.cartItem.deleteMany({
      where: { cart_id: cart.id },
    });

    return { message: 'Keranjang berhasil dikosongkan' };
  }

  /**
   * M5-US4: Checkout dari keranjang menjadi Order (Kontrak K-04 M5 -> M4)
   * AC 1: Given keranjang berisi item, When checkout, Then Order terbentuk lewat kontrak M4
   * AC 2: Given keranjang kosong, When coba checkout, Then sistem cegah & tampilkan pesan (ITEMS_EMPTY)
   */
  async checkout(customerId: number, dto: CheckoutDto, authHeader?: string) {
    const cart = await this.getOrCreateCart(customerId);

    // AC 2: Cek keranjang kosong
    if (!cart.items || cart.items.length === 0) {
      throw new BusinessException(
        'ITEMS_EMPTY',
        'Keranjang masih kosong',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    // Cegah checkout jika ada produk dari partner yang sedang ditangguhkan (M3 partner.suspended)
    const hasSuspended = await this.m4Service.hasSuspendedPartnerProduct(
      cart.items.map((item) => item.product_id),
    );
    if (hasSuspended) {
      throw new BusinessException(
        'PRODUCT_INACTIVE',
        'Ada produk dari partner yang sedang ditangguhkan',
        HttpStatus.CONFLICT,
      );
    }

    // Ambil detail produk aktif dari M4 untuk validasi tipe PRODUCT dan mendapatkan partner_id otomatis
    const activeProducts = await this.m4Service.getActiveProducts();
    const productMap = new Map(activeProducts.map((p) => [String(p.id), p]));

    const serviceItem = cart.items.find((item) => {
      const prod = productMap.get(String(item.product_id));
      return prod?.type && String(prod.type).toUpperCase() === 'SERVICE';
    });
    if (serviceItem) {
      const prod = productMap.get(String(serviceItem.product_id));
      throw new BusinessException(
        'SERVICE_CHECKOUT_NOT_ALLOWED',
        `Layanan "${prod?.name || serviceItem.product_id}" bertipe Jasa dan harus diajukan melalui formulir Permintaan Layanan (bukan checkout produk).`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const firstProduct = productMap.get(String(cart.items[0].product_id));
    const resolvedPartnerId =
      dto.partner_id ||
      (firstProduct?.partner_id !== undefined && firstProduct?.partner_id !== null
        ? String(firstProduct.partner_id)
        : '00000000-0000-0000-0000-000000000002');

    // Siapkan payload sesuai endpoint terbaru M4: POST /api/m4/v1/checkouts (X-Service-Key)
    const checkoutPayload = {
      partner_id: resolvedPartnerId,
      customer_name: dto.customer_name?.trim() || 'Guest Customer',
      customer_phone: dto.customer_phone?.trim() || '+6281200000000',
      shipping_address: dto.shipping_address?.trim() || 'Pengambilan di Unit Usaha BPU',
      items: cart.items.map((item) => ({
        product_service_id: String(item.product_id),
        quantity: item.qty,
      })),
    };

    // AC 1: Kirim checkout ke Modul M4 (POST /api/m4/v1/checkouts -> menghasilkan Invoice + Order + tracking_code 8 digit)
    const createdCheckout = await this.m4Service.createCheckoutFromM5(checkoutPayload);

    // Setelah checkout berhasil dibentuk di M4, kosongkan keranjang customer di M5
    await this.prisma.cartItem.deleteMany({
      where: { cart_id: cart.id },
    });

    return createdCheckout;
  }

  /**
   * Proxy publik untuk melacak status tagihan & pesanan di M4 via kode lacak 8 digit
   * GET /api/m5/v1/track/:kode -> GET /api/m4/v1/track/:kode (X-Service-Key)
   */
  async trackByCode(kode: string) {
    return this.m4Service.trackOrderByCode(kode);
  }

  /**
   * Proxy publik untuk memulai pembayaran Midtrans Snap via kode lacak 8 digit
   * POST /api/m5/v1/track/:kode/payments -> POST /api/m4/v1/track/:kode/payments (X-Service-Key)
   */
  async createPaymentByTrackingCode(kode: string) {
    return this.m4Service.createPaymentByTrackingCode(kode);
  }
}


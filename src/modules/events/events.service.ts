import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  PARTNER_LIFECYCLE_EVENTS,
  PartnerVisibilityService,
} from '../integrations/partner-visibility.service';
import { M3Service } from '../integrations/m3.service';
import { M4Service } from '../integrations/m4.service';
import { InboundEventDto } from './dto/inbound-event.dto';

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly partnerVisibility: PartnerVisibilityService,
    private readonly m3Service: M3Service,
    private readonly m4Service: M4Service,
  ) {}

  /**
   * Menangani event antarmodul dengan jaminan idempotency (Bab 5 & Panduan Integrasi M3 Bab 2.3)
   * 1. Header X-Service-Key sudah diverifikasi oleh ServiceKeyGuard (401 jika salah)
   * 2. Jika event_id sudah pernah diterima -> jawab 200 dan abaikan
   * 3. Proses event_type:
   *    - partner.approved  -> tampilkan toko (partner baru disetujui)
   *    - partner.suspended -> sembunyikan toko dan semua produk partner
   *    - partner.activated -> tampilkan toko dan produknya lagi
   * 4. Simpan event_id dan jawab 200
   */
  async handleEvent(dto: InboundEventDto) {
    // 1. Cek apakah event_id sudah pernah diterima sebelumnya
    const existing = await this.prisma.processedEvent.findUnique({
      where: { event_id: dto.event_id },
    });

    if (existing) {
      this.logger.warn(
        `Event duplikat diabaikan: [${dto.event_id}] ${dto.event_type} dari ${dto.source_module}`,
      );
      return {
        received: true,
        duplicate: true,
        event_id: dto.event_id,
        event_type: dto.event_type,
        message: 'Event sudah pernah diterima sebelumnya (diabaikan)',
      };
    }

    // 2. Simpan event baru ke database (tangani race condition unique constraint P2002)
    try {
      await this.prisma.processedEvent.create({
        data: {
          event_id: dto.event_id,
          event_type: dto.event_type,
          source_module: dto.source_module,
          occurred_at: new Date(dto.occurred_at),
          recipient_role: dto.recipient_role ?? null,
          payload: dto.payload,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        this.logger.warn(
          `Event duplikat (race condition) diabaikan: [${dto.event_id}] ${dto.event_type}`,
        );
        return {
          received: true,
          duplicate: true,
          event_id: dto.event_id,
          event_type: dto.event_type,
          message: 'Event sudah pernah diterima sebelumnya (diabaikan)',
        };
      }
      throw err;
    }

    this.logger.log(
      `Event baru berhasil diterima: [${dto.event_id}] ${dto.event_type} dari ${dto.source_module}`,
    );

    // 3. Pemrosesan event siklus hidup partner dari M3 secara sinkron agar katalog langsung konsisten
    if ((PARTNER_LIFECYCLE_EVENTS as readonly string[]).includes(dto.event_type)) {
      const { partnerId, action } = this.partnerVisibility.applyPartnerEvent(
        dto.event_type,
        dto.payload,
      );

      // Segarkan cache katalog partner (M3) & produk (M4) segera
      this.m3Service.invalidateCache();
      this.m4Service.invalidateCache();

      if (dto.event_type === 'partner.suspended') {
        this.logger.log(
          `Partner #${partnerId ?? 'unknown'} ditangguhkan: toko dan semua produk disembunyikan dari katalog M5`,
        );
      } else if (dto.event_type === 'partner.activated') {
        this.logger.log(
          `Partner #${partnerId ?? 'unknown'} diaktifkan kembali: toko dan produk ditampilkan kembali di katalog M5`,
        );
      } else if (dto.event_type === 'partner.approved') {
        this.logger.log(
          `Partner #${partnerId ?? 'unknown'} disetujui: toko ditampilkan di katalog M5`,
        );
      }

      return {
        received: true,
        duplicate: false,
        event_id: dto.event_id,
        event_type: dto.event_type,
        partner_id: partnerId,
        action,
        message: 'Event partner berhasil diproses',
      };
    }

    // 4. Eksekusi asynchronous untuk event modul lain (bila ada)
    this.dispatchAsync(dto);

    return {
      received: true,
      duplicate: false,
      event_id: dto.event_id,
      event_type: dto.event_type,
      message: 'Event berhasil diterima',
    };
  }

  private dispatchAsync(dto: InboundEventDto) {
    setImmediate(async () => {
      try {
        if (dto.event_type === 'order.paid' || dto.event_type === 'sale.paid') {
          this.logger.log(`Memproses notifikasi pesanan lunas untuk payload:`, dto.payload);
        }
      } catch (err: any) {
        this.logger.error(`Gagal memproses background event: ${err?.message || err}`);
      }
    });
  }
}

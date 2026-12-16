import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

export const PARTNER_LIFECYCLE_EVENTS = [
  'partner.approved',
  'partner.suspended',
  'partner.activated',
] as const;

export type PartnerLifecycleEventType = (typeof PARTNER_LIFECYCLE_EVENTS)[number];

export interface PartnerEventSnapshot {
  id: number;
  user_id?: number | null;
  unit_usaha_id?: number | null;
  name?: string;
  category?: string;
  status?: string;
}

@Injectable()
export class PartnerVisibilityService {
  private readonly logger = new Logger(PartnerVisibilityService.name);
  private readonly syncTtlMs = 15_000;
  private lastSyncedAt = 0;
  private inFlightSync: Promise<void> | null = null;

  private suspendedPartnerIds = new Set<number>();
  private approvedPartners = new Map<number, PartnerEventSnapshot>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Mengekstrak partner_id integer sesuai kesepakatan M3 (K-06 & Panduan Penangguhan Bab 3)
   */
  extractNumericPartnerId(payload: any): number | null {
    if (!payload || typeof payload !== 'object') return null;

    const raw = payload.partner_id ?? payload.id;
    if (raw === undefined || raw === null || raw === '') return null;

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) return null;
    return parsed;
  }

  /**
   * Menyinkronkan status penangguhan/aktivasi partner dari tabel processed_events
   * agar tetap persisten lintas instance / cold-start serverless Vercel.
   */
  private async ensureSynced(): Promise<void> {
    const now = Date.now();
    if (this.lastSyncedAt > 0 && now - this.lastSyncedAt < this.syncTtlMs) {
      return;
    }

    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    this.inFlightSync = (async () => {
      try {
        const events = await this.prisma.processedEvent.findMany({
          where: {
            event_type: { in: [...PARTNER_LIFECYCLE_EVENTS] },
          },
          orderBy: [{ occurred_at: 'asc' }, { received_at: 'asc' }],
          select: {
            event_type: true,
            payload: true,
          },
        });

        const nextSuspended = new Set<number>();
        const nextApproved = new Map<number, PartnerEventSnapshot>();

        for (const ev of events) {
          this.reduceEventIntoState(ev.event_type, ev.payload, nextSuspended, nextApproved);
        }

        this.suspendedPartnerIds = nextSuspended;
        this.approvedPartners = nextApproved;
        this.lastSyncedAt = Date.now();
      } catch (err: any) {
        this.logger.warn(
          `Gagal menyinkronkan status partner dari processed_events, memakai state memori lokal: ${err?.message || err}`,
        );
      }
    })();

    try {
      await this.inFlightSync;
    } finally {
      this.inFlightSync = null;
    }
  }

  private reduceEventIntoState(
    eventType: string,
    payload: any,
    suspendedSet: Set<number>,
    approvedMap: Map<number, PartnerEventSnapshot>,
  ): { partnerId: number | null; action: 'hidden' | 'shown' | 'ignored' } {
    const partnerId = this.extractNumericPartnerId(payload);
    if (partnerId === null) {
      return { partnerId: null, action: 'ignored' };
    }

    if (eventType === 'partner.suspended') {
      suspendedSet.add(partnerId);
      approvedMap.delete(partnerId);
      return { partnerId, action: 'hidden' };
    }

    if (eventType === 'partner.activated' || eventType === 'partner.approved') {
      suspendedSet.delete(partnerId);
      approvedMap.set(partnerId, {
        id: partnerId,
        user_id: payload?.user_id ? Number(payload.user_id) : null,
        unit_usaha_id: payload?.unit_usaha_id ? Number(payload.unit_usaha_id) : null,
        name: payload?.name || payload?.nama_usaha,
        category: payload?.category || payload?.kategori_usaha,
        status: 'terverifikasi',
      });
      return { partnerId, action: 'shown' };
    }

    return { partnerId, action: 'ignored' };
  }

  /**
   * Menerapkan perubahan visibilitas secara langsung di memori setelah event diterima & disimpan.
   */
  applyPartnerEvent(
    eventType: string,
    payload: any,
  ): { partnerId: number | null; action: 'hidden' | 'shown' | 'ignored' } {
    const result = this.reduceEventIntoState(
      eventType,
      payload,
      this.suspendedPartnerIds,
      this.approvedPartners,
    );
    this.lastSyncedAt = Date.now();
    return result;
  }

  /**
   * Mengembalikan himpunan ID integer partner yang saat ini ditangguhkan.
   */
  async getSuspendedPartnerIds(): Promise<Set<number>> {
    await this.ensureSynced();
    return new Set(this.suspendedPartnerIds);
  }

  /**
   * Mengecek apakah partner_id tertentu sedang ditangguhkan.
   */
  async isPartnerSuspended(partnerId?: number | string | null): Promise<boolean> {
    if (partnerId === undefined || partnerId === null || partnerId === '') {
      return false;
    }

    const numericId = Number(partnerId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return false;
    }

    const suspended = await this.getSuspendedPartnerIds();
    return suspended.has(numericId);
  }

  /**
   * Mengembalikan daftar metadata partner yang pernah menerima event partner.approved / partner.activated.
   */
  async getApprovedPartnerSnapshots(): Promise<Map<number, PartnerEventSnapshot>> {
    await this.ensureSynced();
    return new Map(this.approvedPartners);
  }

  invalidateCache(): void {
    this.lastSyncedAt = 0;
  }
}

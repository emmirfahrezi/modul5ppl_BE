/// <reference types="jest" />
import { ExecutionContext, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServiceKeyGuard } from './guards/service-key.guard';
import { EventsService } from './events.service';
import { PartnerVisibilityService } from '../integrations/partner-visibility.service';
import { M3Service } from '../integrations/m3.service';
import { M4Service } from '../integrations/m4.service';
import { BusinessException } from '../../common/exceptions/business.exception';

function createMockExecutionContext(headers: Record<string, any>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

describe('Integrasi Penangguhan Partner M3 -> M5 (Bab 2.2 & 2.3)', () => {
  describe('ServiceKeyGuard (validasi X-Service-Key)', () => {
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'M3_EVENT_SERVICE_KEY') return 'secret-key-from-m3';
        if (key === 'M5_SERVICE_KEY') return 'secret-key-m4';
        return undefined;
      }),
    } as unknown as ConfigService;

    const guard = new ServiceKeyGuard(configService);

    it('menolak dengan 401 jika header X-Service-Key tidak ada', () => {
      const ctx = createMockExecutionContext({});
      expect(() => guard.canActivate(ctx)).toThrow(BusinessException);
      try {
        guard.canActivate(ctx);
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      }
    });

    it('menolak dengan 401 jika header X-Service-Key salah', () => {
      const ctx = createMockExecutionContext({ 'x-service-key': 'kunci-salah' });
      try {
        guard.canActivate(ctx);
        throw new Error('Seharusnya melempar 401');
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
        expect(err.code).toBe('INVALID_SERVICE_KEY');
      }
    });

    it('mengizinkan request jika header X-Service-Key cocok dengan M3_EVENT_SERVICE_KEY atau M5_SERVICE_KEY', () => {
      expect(
        guard.canActivate(createMockExecutionContext({ 'x-service-key': 'secret-key-from-m3' })),
      ).toBe(true);
      expect(guard.canActivate(createMockExecutionContext({ 'x-service-key': 'secret-key-m4' }))).toBe(
        true,
      );
    });
  });

  describe('EventsService + PartnerVisibility + M3/M4 Catalog Filtering', () => {
    let storedEvents: any[];
    let prismaMock: any;
    let visibilityService: PartnerVisibilityService;
    let m3Service: M3Service;
    let m4Service: M4Service;
    let eventsService: EventsService;
    let fetchSpy: jest.SpyInstance;

    beforeEach(() => {
      fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
        const url = String(input);
        if (url.includes('/partners')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  id: 1,
                  partner_id: 'PRT-20261108-A9F2',
                  unit_usaha_id: 1,
                  user_id: 41,
                  nama_usaha: 'CV Media Grafika Pasundan',
                  kategori_usaha: 'Jasa',
                  status: 'terverifikasi',
                },
                {
                  id: 2,
                  partner_id: 'PRT-20261108-B3C1',
                  unit_usaha_id: 1,
                  user_id: 42,
                  nama_usaha: 'Konveksi Pasundan Apparel',
                  kategori_usaha: 'Produk',
                  status: 'terverifikasi',
                },
              ],
            }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { id: '101', name: 'Cetak Brosur', price: 25000, partner_id: 1, is_active: true },
              { id: '102', name: 'Cetak Banner', price: 50000, partner_id: 1, is_active: true },
              { id: '201', name: 'Jaket Almamater', price: 150000, partner_id: 2, is_active: true },
            ],
          }),
        } as Response;
      });

      storedEvents = [];
      prismaMock = {
        processedEvent: {
          findUnique: jest.fn(async ({ where }: any) =>
            storedEvents.find((e) => e.event_id === where.event_id) || null,
          ),
          create: jest.fn(async ({ data }: any) => {
            if (storedEvents.some((e) => e.event_id === data.event_id)) {
              const dupErr: any = new Error('Unique constraint failed');
              dupErr.code = 'P2002';
              throw dupErr;
            }
            const record = { ...data, received_at: new Date() };
            storedEvents.push(record);
            return record;
          }),
          findMany: jest.fn(async ({ where }: any) => {
            const allowed: string[] = where?.event_type?.in || [];
            return storedEvents
              .filter((e) => allowed.includes(e.event_type))
              .sort((a, b) => a.occurred_at.getTime() - b.occurred_at.getTime());
          }),
        },
      };

      const configMock = {
        get: jest.fn((key: string) => {
          if (key === 'M3_BASE_URL') return '';
          if (key === 'M3_PUBLIC_URL') return 'https://araya-business-hub-m3.vercel.app';
          if (key === 'M4_BASE_URL') return '';
          return undefined;
        }),
      } as unknown as ConfigService;

      visibilityService = new PartnerVisibilityService(prismaMock);
      m3Service = new M3Service(configMock, visibilityService);
      m4Service = new M4Service(configMock, visibilityService);

      eventsService = new EventsService(prismaMock, visibilityService, m3Service, m4Service);
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('menyertakan report_url dengan partner_id integer dari M3 di tiap toko', async () => {
      const partners = await m3Service.getVerifiedPartners();
      expect(partners.length).toBeGreaterThan(0);
      expect(partners[0].report_url).toBe(
        `https://araya-business-hub-m3.vercel.app/lapor/?partner_id=${partners[0].id}`,
      );
    });

    it('mengabaikan event duplikat berdasarkan event_id dan tetap membalas 200 (idempotent)', async () => {
      const eventDto = {
        event_id: '8f3a1b2c-1111-4111-8111-111111111111',
        event_type: 'partner.suspended',
        source_module: 'M3',
        occurred_at: '2026-12-08T10:30:00+07:00',
        recipient_role: null,
        payload: {
          partner_id: 1,
          user_id: 41,
          unit_usaha_id: 1,
          name: 'CV Media Grafika Pasundan',
          category: 'Jasa',
          status: 'ditangguhkan',
        },
      };

      const first = await eventsService.handleEvent(eventDto);
      expect(first.received).toBe(true);
      expect(first.duplicate).toBe(false);

      const second = await eventsService.handleEvent(eventDto);
      expect(second.received).toBe(true);
      expect(second.duplicate).toBe(true);
      expect(prismaMock.processedEvent.create).toHaveBeenCalledTimes(1);
    });

    it('partner.suspended menyembunyikan toko dan semua produk partner, lalu partner.activated menampilkannya lagi', async () => {
      // Awalnya partner #1 dan produknya tampil
      expect(await m3Service.getPartnerById(1)).not.toBeNull();
      expect((await m4Service.getActiveProducts()).map((p) => p.id)).toEqual(['101', '102', '201']);

      // 1. Terima event partner.suspended untuk partner_id = 1
      const suspendRes = await eventsService.handleEvent({
        event_id: '8f3a1b2c-2222-4222-8222-222222222222',
        event_type: 'partner.suspended',
        source_module: 'M3',
        occurred_at: '2026-12-08T10:30:00+07:00',
        recipient_role: null,
        payload: {
          partner_id: 1,
          user_id: 41,
          unit_usaha_id: 1,
          name: 'CV Media Grafika Pasundan',
          category: 'Jasa',
          status: 'ditangguhkan',
        },
      });
      expect(suspendRes.action).toBe('hidden');

      // Toko partner #1 dan seluruh produknya (101, 102) tersembunyi; partner #2 tetap tampil
      expect(await m3Service.getPartnerById(1)).toBeNull();
      expect(await m3Service.getPartnerById(2)).not.toBeNull();
      expect((await m4Service.getActiveProducts()).map((p) => p.id)).toEqual(['201']);
      expect(await m4Service.getProductById('101')).toBeNull();
      expect(await m4Service.hasSuspendedPartnerProduct(['101'])).toBe(true);
      expect(await m4Service.hasSuspendedPartnerProduct(['201'])).toBe(false);

      // 2. Simulasi cold-start serverless (invalidate memory cache): state tetap pulih dari processed_events
      visibilityService.invalidateCache();
      expect(await visibilityService.isPartnerSuspended(1)).toBe(true);

      // 3. Terima event partner.activated setelah banding disetujui admin M3
      const activateRes = await eventsService.handleEvent({
        event_id: '8f3a1b2c-3333-4333-8333-333333333333',
        event_type: 'partner.activated',
        source_module: 'M3',
        occurred_at: '2026-12-08T11:00:00+07:00',
        recipient_role: null,
        payload: {
          partner_id: 1,
          user_id: 41,
          unit_usaha_id: 1,
          name: 'CV Media Grafika Pasundan',
          category: 'Jasa',
          status: 'terverifikasi',
        },
      });
      expect(activateRes.action).toBe('shown');

      // Toko partner #1 dan produknya tampil kembali
      expect(await m3Service.getPartnerById(1)).not.toBeNull();
      expect((await m4Service.getActiveProducts()).map((p) => p.id)).toEqual(['101', '102', '201']);
    });

    it('partner.approved menampilkan toko partner baru dengan report_url valid', async () => {
      const approveRes = await eventsService.handleEvent({
        event_id: '8f3a1b2c-4444-4444-8444-444444444444',
        event_type: 'partner.approved',
        source_module: 'M3',
        occurred_at: '2026-12-08T12:00:00+07:00',
        recipient_role: null,
        payload: {
          partner_id: 12,
          user_id: 55,
          unit_usaha_id: 2,
          name: 'Toko Roti Barokah',
          category: 'Produk',
          status: 'terverifikasi',
        },
      });

      expect(approveRes.action).toBe('shown');
      const newPartner = await m3Service.getPartnerById(12);
      expect(newPartner).not.toBeNull();
      expect(newPartner?.nama_usaha).toBe('Toko Roti Barokah');
      expect(newPartner?.report_url).toBe(
        'https://araya-business-hub-m3.vercel.app/lapor/?partner_id=12',
      );
    });
  });
});

import { Injectable, Logger, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BusinessException } from '../../common/exceptions/business.exception';
import { PartnerVisibilityService } from './partner-visibility.service';

export interface PartnerDto {
  id: number;
  partner_id: string;
  unit_usaha_id?: number | null;
  user_id?: number | null;
  nama_usaha: string;
  name?: string;
  kategori_usaha: string;
  category?: string;
  deskripsi_usaha?: string;
  description?: string;
  alamat_usaha?: string;
  address?: string;
  nomor_telepon_usaha?: string;
  phone?: string;
  email_usaha?: string;
  email?: string;
  profil_usaha?: string;
  image_url?: string;
  logo_url?: string;
  report_url?: string;
  status: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

@Injectable()
export class M3Service {
  private readonly logger = new Logger(M3Service.name);
  private readonly baseUrl: string;
  private readonly publicBaseUrl: string;
  private readonly cacheTtlMs = 60_000;
  private partnersCache: { data: PartnerDto[]; expiresAt: number } | null = null;
  private inFlightPartners: Promise<PartnerDto[]> | null = null;

  // Fallback mock data mitra terverifikasi jika server M3 offline/cold-start
  private readonly mockPartners: PartnerDto[] = [
    {
      id: 1,
      partner_id: 'PRT-20261108-A9F2',
      unit_usaha_id: 1,
      user_id: 41,
      nama_usaha: 'CV Media Grafika Pasundan',
      name: 'CV Media Grafika Pasundan',
      kategori_usaha: 'Jasa',
      category: 'Jasa',
      deskripsi_usaha: 'Mitra percetakan buku, kalender, dan seminar kit resmi BPU',
      description: 'Mitra percetakan buku, kalender, dan seminar kit resmi BPU',
      alamat_usaha: 'Jl. Tamansari No. 6-8, Bandung',
      address: 'Jl. Tamansari No. 6-8, Bandung',
      nomor_telepon_usaha: '081223344556',
      phone: '081223344556',
      email_usaha: 'mediagrafika@unpas.ac.id',
      email: 'mediagrafika@unpas.ac.id',
      profil_usaha: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=300',
      status: 'terverifikasi',
      created_at: '2026-11-08T10:00:00+07:00',
      updated_at: '2026-11-08T10:00:00+07:00',
    },
    {
      id: 2,
      partner_id: 'PRT-20261108-B3C1',
      unit_usaha_id: 1,
      user_id: 42,
      nama_usaha: 'Konveksi Pasundan Apparel',
      name: 'Konveksi Pasundan Apparel',
      kategori_usaha: 'Produk',
      category: 'Produk',
      deskripsi_usaha: 'Produsen jaket almamater, toga wisuda, dan kaos promosi',
      description: 'Produsen jaket almamater, toga wisuda, dan kaos promosi',
      alamat_usaha: 'Jl. Lengkong Besar No. 45, Bandung',
      address: 'Jl. Lengkong Besar No. 45, Bandung',
      nomor_telepon_usaha: '081399887766',
      phone: '081399887766',
      email_usaha: 'apparel@unpas.ac.id',
      email: 'apparel@unpas.ac.id',
      profil_usaha: 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?w=300',
      status: 'terverifikasi',
      created_at: '2026-11-08T11:00:00+07:00',
      updated_at: '2026-11-08T11:00:00+07:00',
    },
    {
      id: 3,
      partner_id: 'PRT-20261109-C7E4',
      unit_usaha_id: 2,
      user_id: 43,
      nama_usaha: 'Dapur Berkah Katering',
      name: 'Dapur Berkah Katering',
      kategori_usaha: 'Produk',
      category: 'Produk',
      deskripsi_usaha: 'Penyedia prasmanan dan nasi kotak halal untuk seminar & rapat',
      description: 'Penyedia prasmanan dan nasi kotak halal untuk seminar & rapat',
      alamat_usaha: 'Jl. Dr. Setiabudi No. 193, Bandung',
      address: 'Jl. Dr. Setiabudi No. 193, Bandung',
      nomor_telepon_usaha: '085711223344',
      phone: '085711223344',
      email_usaha: 'dapurberkah@gmail.com',
      email: 'dapurberkah@gmail.com',
      profil_usaha: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=300',
      status: 'terverifikasi',
      created_at: '2026-11-09T09:00:00+07:00',
      updated_at: '2026-11-09T09:00:00+07:00',
    },
    {
      id: 4,
      partner_id: 'PRT-20261110-D2F8',
      unit_usaha_id: 3,
      user_id: 44,
      nama_usaha: 'Pasundan Creative & IT Lab',
      name: 'Pasundan Creative & IT Lab',
      kategori_usaha: 'Jasa',
      category: 'Jasa',
      deskripsi_usaha: 'Jasa audit siber, sertifikasi digital marketing, dan desain visual',
      description: 'Jasa audit siber, sertifikasi digital marketing, dan desain visual',
      alamat_usaha: 'Jl. Wartawan No. 12, Bandung',
      address: 'Jl. Wartawan No. 12, Bandung',
      nomor_telepon_usaha: '087812345678',
      phone: '087812345678',
      email_usaha: 'creativelab@unpas.ac.id',
      email: 'creativelab@unpas.ac.id',
      profil_usaha: 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=300',
      status: 'terverifikasi',
      created_at: '2026-11-10T14:00:00+07:00',
      updated_at: '2026-11-10T14:00:00+07:00',
    },
  ];

  constructor(
    private readonly configService: ConfigService,
    private readonly partnerVisibility: PartnerVisibilityService,
  ) {
    this.baseUrl =
      this.configService.get<string>('M3_BASE_URL') ||
      'https://araya-business-hub-m3.vercel.app/api/m3/v1';
    this.publicBaseUrl = (
      this.configService.get<string>('M3_PUBLIC_URL') ||
      'https://araya-business-hub-m3.vercel.app'
    ).replace(/\/+$/, '');
  }

  /**
   * Membangun tautan ikon bendera lapor M3 sesuai Panduan Integrasi Bab 2.2 & 2.3:
   * https://araya-business-hub-m3.vercel.app/lapor/?partner_id=<id integer dari M3>
   */
  buildReportUrl(partnerNumericId: number): string {
    return `${this.publicBaseUrl}/lapor/?partner_id=${partnerNumericId}`;
  }

  /**
   * Menghapus cache partner di memori saat event M3 (approved/suspended/activated) diterima
   */
  invalidateCache(): void {
    this.partnersCache = null;
    this.inFlightPartners = null;
  }

  private enrichPartner(partner: PartnerDto): PartnerDto {
    const numericId = Number(partner.id);
    return {
      ...partner,
      id: numericId,
      report_url: this.buildReportUrl(numericId),
    };
  }

  private applyFilters(
    items: PartnerDto[],
    suspendedPartnerIds: Set<number>,
    query?: { q?: string; unit_usaha_id?: number; category?: string },
  ): PartnerDto[] {
    let results = items.filter(
      (p) => p.status === 'terverifikasi' && !suspendedPartnerIds.has(Number(p.id)),
    );

    if (query?.unit_usaha_id !== undefined && query?.unit_usaha_id !== null) {
      results = results.filter(
        (p) =>
          p.unit_usaha_id !== undefined &&
          p.unit_usaha_id !== null &&
          Number(p.unit_usaha_id) === Number(query.unit_usaha_id),
      );
    }

    if (query?.category) {
      const cat = query.category.trim().toLowerCase();
      results = results.filter(
        (p) =>
          (p.kategori_usaha && p.kategori_usaha.toLowerCase() === cat) ||
          (p.category && p.category.toLowerCase() === cat),
      );
    }

    if (query?.q && query.q.trim() !== '') {
      const keyword = query.q.trim().toLowerCase();
      results = results.filter(
        (p) =>
          (p.nama_usaha && p.nama_usaha.toLowerCase().includes(keyword)) ||
          (p.name && p.name.toLowerCase().includes(keyword)) ||
          (p.kategori_usaha && p.kategori_usaha.toLowerCase().includes(keyword)) ||
          (p.deskripsi_usaha && p.deskripsi_usaha.toLowerCase().includes(keyword)) ||
          (p.alamat_usaha && p.alamat_usaha.toLowerCase().includes(keyword)) ||
          (p.partner_id && p.partner_id.toLowerCase().includes(keyword)),
      );
    }

    return results;
  }

  /**
   * Mengambil daftar partner/mitra terverifikasi (Kontrak K-06 M3 -> M5)
   * GET /api/m3/v1/partners?status=terverifikasi
   * Menyaring partner yang sedang ditangguhkan (event partner.suspended) dan menyertakan report_url
   */
  async getVerifiedPartners(query?: {
    q?: string;
    unit_usaha_id?: number;
    category?: string;
  }): Promise<PartnerDto[]> {
    const [rawPartners, suspendedPartnerIds, approvedSnapshots] = await Promise.all([
      this.fetchAllPartners(),
      this.partnerVisibility.getSuspendedPartnerIds(),
      this.partnerVisibility.getApprovedPartnerSnapshots(),
    ]);

    const mergedById = new Map<number, PartnerDto>();
    for (const p of rawPartners) {
      mergedById.set(Number(p.id), this.enrichPartner(p));
    }

    // Jika ada partner baru dari event partner.approved yang belum muncul di cache/fallback
    for (const [id, snap] of approvedSnapshots.entries()) {
      if (!mergedById.has(id) && !suspendedPartnerIds.has(id)) {
        mergedById.set(
          id,
          this.enrichPartner({
            id,
            partner_id: `PRT-${id}`,
            unit_usaha_id: snap.unit_usaha_id ?? null,
            user_id: snap.user_id ?? null,
            nama_usaha: snap.name || `Mitra #${id}`,
            name: snap.name || `Mitra #${id}`,
            kategori_usaha: snap.category || 'Produk',
            category: snap.category || 'Produk',
            deskripsi_usaha: '',
            description: '',
            alamat_usaha: '',
            address: '',
            nomor_telepon_usaha: '',
            phone: '',
            email_usaha: '',
            email: '',
            profil_usaha: '',
            image_url: '',
            status: 'terverifikasi',
          }),
        );
      }
    }

    return this.applyFilters(Array.from(mergedById.values()), suspendedPartnerIds, query);
  }

  private async fetchAllPartners(): Promise<PartnerDto[]> {
    const now = Date.now();
    if (this.partnersCache && this.partnersCache.expiresAt > now) {
      return this.partnersCache.data;
    }

    if (this.inFlightPartners) {
      return this.inFlightPartners;
    }

    this.inFlightPartners = (async () => {
      if (this.baseUrl) {
        try {
          const cleanBase = this.baseUrl.replace(/\/+$/, '');
          const url = new URL(
            cleanBase.endsWith('/partners') ? cleanBase : `${cleanBase}/partners`,
          );
          url.searchParams.set('status', 'terverifikasi');
          url.searchParams.set('per_page', '100');

          const response = await fetch(url.toString(), {
            headers: {
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(5000),
          });

          if (response.ok) {
            const result = await response.json();
            const rawItems: any[] = Array.isArray(result) ? result : result.data || [];
            const mapped: PartnerDto[] = rawItems
              .filter((p: any) => p.status === 'terverifikasi')
              .map((p: any) =>
                this.enrichPartner({
                  id: Number(p.id),
                  partner_id: String(p.partner_id || `PRT-${p.id}`),
                  unit_usaha_id: p.unit_usaha_id ? Number(p.unit_usaha_id) : null,
                  user_id: p.user_id ? Number(p.user_id) : null,
                  nama_usaha: p.nama_usaha || p.name || 'Mitra BPU',
                  name: p.nama_usaha || p.name || 'Mitra BPU',
                  kategori_usaha: p.kategori_usaha || p.category || 'Produk',
                  category: p.kategori_usaha || p.category || 'Produk',
                  deskripsi_usaha: p.deskripsi_usaha || p.description || '',
                  description: p.deskripsi_usaha || p.description || '',
                  alamat_usaha: p.alamat_usaha || p.address || '',
                  address: p.alamat_usaha || p.address || '',
                  nomor_telepon_usaha: p.nomor_telepon_usaha || p.phone || '',
                  phone: p.nomor_telepon_usaha || p.phone || '',
                  email_usaha: p.email_usaha || p.email || '',
                  email: p.email_usaha || p.email || '',
                  profil_usaha: p.logo_url || p.profil_usaha || p.image_url || '',
                  image_url: p.logo_url || p.profil_usaha || p.image_url || '',
                  logo_url: p.logo_url || p.profil_usaha || p.image_url || '',
                  status: p.status || 'terverifikasi',
                  created_at: p.created_at,
                  updated_at: p.updated_at,
                }),
              );

            this.partnersCache = {
              data: mapped,
              expiresAt: Date.now() + this.cacheTtlMs,
            };
            return mapped;
          } else {
            const errRes = await response.json().catch(() => null);
            this.logger.warn(
              `M3 API merespons status ${response.status}: ${errRes?.message || response.statusText}. Menggunakan fallback data.`,
            );
          }
        } catch (err: any) {
          this.logger.warn(
            `Gagal memanggil M3 API (${this.baseUrl}): ${err?.message || err}. Menggunakan fallback data.`,
          );
        }
      }

      if (this.partnersCache) {
        return this.partnersCache.data;
      }

      return this.mockPartners.map((p) => this.enrichPartner(p));
    })();

    try {
      return await this.inFlightPartners;
    } finally {
      this.inFlightPartners = null;
    }
  }

  async getPartnerById(idOrPartnerId: string | number): Promise<PartnerDto | null> {
    const all = await this.getVerifiedPartners();
    const str = String(idOrPartnerId).trim().toLowerCase();
    return (
      all.find(
        (p) =>
          String(p.id) === str ||
          String(p.partner_id).toLowerCase() === str,
      ) || null
    );
  }

  /**
   * Meneruskan laporan pembeli terhadap toko/partner terverifikasi ke Modul M3 (M3-US4)
   * POST /api/m3/v1/partners/{id}/reports (Publik, tanpa login)
   */
  async reportPartner(
    idOrPartnerId: string | number,
    payload: { kategori: string; keterangan?: string | null },
    clientMeta?: { userAgent?: string; forwardedFor?: string },
  ) {
    // Jika FE mengirim kode partner_id (mis. PRT-...), cari id integer-nya dari daftar partner M3
    let numericId = Number(idOrPartnerId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      const partner = await this.getPartnerById(idOrPartnerId);
      if (!partner) {
        throw new BusinessException(
          'NOT_FOUND',
          `Partner ${idOrPartnerId} tidak ditemukan`,
          HttpStatus.NOT_FOUND,
        );
      }
      numericId = Number(partner.id);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (clientMeta?.userAgent) {
      headers['User-Agent'] = clientMeta.userAgent;
    }
    if (clientMeta?.forwardedFor) {
      headers['X-Forwarded-For'] = clientMeta.forwardedFor;
    }

    try {
      const response = await fetch(`${this.baseUrl}/partners/${numericId}/reports`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kategori: payload.kategori,
          keterangan: payload.kategori === 'lainnya' ? (payload.keterangan ?? '') : null,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const resData = await response.json().catch(() => null);

      if (!response.ok) {
        const errCode = resData?.error?.code || 'REPORT_FAILED';
        const errMsg = resData?.error?.message || 'Gagal mengirim laporan ke Modul M3';
        const errFields = resData?.error?.fields || undefined;
        throw new BusinessException(errCode, errMsg, response.status, errFields);
      }

      return {
        partner_id: numericId,
        kategori: payload.kategori,
        keterangan: payload.kategori === 'lainnya' ? (payload.keterangan ?? null) : null,
        message: resData?.message || 'Terima kasih, laporan Anda sudah kami terima.',
      };
    } catch (err: any) {
      if (err instanceof BusinessException) throw err;
      this.logger.error(
        `Gagal mengirim laporan partner #${numericId} ke M3 (${this.baseUrl}): ${err?.message || err}`,
      );
      throw new BusinessException(
        'M3_UNAVAILABLE',
        'Layanan pelaporan Modul M3 sedang tidak dapat dihubungi',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }
}

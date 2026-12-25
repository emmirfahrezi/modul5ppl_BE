import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { M2Service } from '../integrations/m2.service';
import { M4Service } from '../integrations/m4.service';
import { CreateServiceRequestDto } from './dto/create-service-request.dto';

@Injectable()
export class ServiceRequestsService {
  private readonly logger = new Logger(ServiceRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly m2Service: M2Service,
    private readonly m4Service: M4Service,
  ) {}

  /**
   * M5-US2: Mengisi formulir permintaan layanan, menyimpan di M5, dan meneruskan ke Modul M4 (POST /api/m4/v1/service-requests)
   */
  async create(dto: CreateServiceRequestDto, customerId?: number) {
    const unitUsahaId = dto.unit_usaha_id ?? 1;

    // Verifikasi ketersediaan unit usaha di M2
    const businessUnits = await this.m2Service.getActiveBusinessUnits();
    const targetUnit = businessUnits.find((u) => u.id === unitUsahaId);

    // Tentukan partner_id untuk diteruskan ke M4 (prioritas: dto.partner_id -> partner dari service_id -> default Partner Jasa M4)
    let resolvedPartnerId = dto.partner_id;
    if (!resolvedPartnerId && dto.service_id) {
      const targetService = await this.m4Service.getProductById(dto.service_id);
      if (targetService?.partner_id) {
        resolvedPartnerId = String(targetService.partner_id);
      }
    }
    if (!resolvedPartnerId) {
      resolvedPartnerId = '00000000-0000-0000-0000-000000000001';
    }

    // Simpan ke database lokal M5
    const request = await this.prisma.serviceRequest.create({
      data: {
        customer_id: customerId || null,
        unit_usaha_id: unitUsahaId,
        service_id: dto.service_id || null,
        customer_name: dto.customer_name,
        customer_email: dto.customer_email,
        customer_phone: dto.customer_phone,
        title: dto.title,
        description: dto.description,
        status: 'diteruskan', // status langsung "diteruskan" sesuai AC M5-US2
      },
    });

    // Teruskan permintaan jasa ke Modul M4 (POST /api/m4/v1/service-requests via X-Service-Key)
    const m4Result = await this.m4Service.forwardServiceRequestToM4({
      partner_id: resolvedPartnerId,
      customer_name: dto.customer_name,
      customer_phone: dto.customer_phone,
      customer_email: dto.customer_email || null,
      product_service_id: dto.service_id || null,
      title: dto.title,
      notes: dto.description || null,
    });

    this.logger.log(
      `Permintaan layanan #${request.id} berhasil diteruskan ke unit usaha: ${targetUnit ? targetUnit.name : unitUsahaId} (M4 sync: ${m4Result ? 'OK' : 'fallback lokal'})`,
    );

    return {
      ...request,
      partner_id: resolvedPartnerId,
      unit_usaha_name: targetUnit ? targetUnit.name : `Unit Usaha #${unitUsahaId}`,
      m4_forwarded: Boolean(m4Result),
      m4_service_request: m4Result || null,
    };
  }

  async findByCustomer(customerId: number) {
    return this.prisma.serviceRequest.findMany({
      where: { customer_id: customerId },
      orderBy: { created_at: 'desc' },
    });
  }

  async findById(id: number) {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id },
    });
    if (!request) {
      throw new NotFoundException(`Permintaan layanan #${id} tidak ditemukan`);
    }
    return request;
  }

  async findByUnitUsaha(unitUsahaId: number) {
    return this.prisma.serviceRequest.findMany({
      where: { unit_usaha_id: unitUsahaId },
      orderBy: { created_at: 'desc' },
    });
  }
}


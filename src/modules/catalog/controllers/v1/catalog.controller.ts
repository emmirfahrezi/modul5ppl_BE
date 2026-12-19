import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiTags,
  ApiParam,
  ApiOkResponse,
  ApiCreatedResponse,
} from '@nestjs/swagger';
import { Public } from '../../../../common/decorators/public.decorator';
import { CatalogService } from '../../catalog.service';
import { CatalogQueryDto } from '../../dto/catalog-query.dto';
import { PartnerQueryDto } from '../../dto/partner-query.dto';
import { ReportPartnerDto } from '../../dto/report-partner.dto';

@ApiTags('Catalog')
@Controller({
  path: 'catalog',
  version: '1',
})
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Public()
  @Get('overview')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Melihat profil & katalog seluruh unit usaha BPU (M5-US1)',
    description: 'Menampilkan seluruh unit usaha aktif dan katalog produk dalam satu tampilan beranda customer',
  })
  @ApiOkResponse({ description: 'Data unit usaha dan katalog berhasil diambil' })
  async getOverview() {
    return this.catalogService.getOverview();
  }

  @Public()
  @Get('business-units')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Daftar unit usaha BPU aktif (M5-US1)',
    description: 'Mengambil daftar unit usaha aktif yang tersedia untuk customer',
  })
  async getBusinessUnits() {
    return this.catalogService.getBusinessUnits();
  }

  @Public()
  @Get('partners')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Daftar mitra/partner BPU terverifikasi (Kontrak K-06)',
    description:
      'Mengambil daftar mitra/partner BPU yang berstatus terverifikasi dari Modul M3 untuk etalase katalog customer',
  })
  @ApiOkResponse({ description: 'Daftar partner terverifikasi berhasil diambil' })
  async getPartners(@Query() query: PartnerQueryDto) {
    return this.catalogService.getPartners(query);
  }

  @Public()
  @Get('report-categories')
  @Header('Cache-Control', 'public, max-age=300, s-maxage=600')
  @ApiOperation({
    summary: 'Daftar kategori laporan partner (M3-US4)',
    description:
      'Mengembalikan daftar enum kategori laporan pembeli beserta label bahasa Indonesia sesuai kontrak Modul M3 untuk dropdown form lapor toko',
  })
  @ApiOkResponse({ description: 'Daftar kategori laporan berhasil diambil' })
  getReportCategories() {
    return this.catalogService.getPartnerReportCategories();
  }

  @Public()
  @Get('partners/:id')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Detail profil partner BPU (Kontrak K-06)',
    description: 'Mengambil profil detail satu partner terverifikasi berdasarkan ID atau partner_id',
  })
  @ApiParam({ name: 'id', type: String, example: '1' })
  async getPartnerById(@Param('id') id: string) {
    return this.catalogService.getPartnerById(id);
  }

  @Public()
  @Post('partners/:id/reports')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Laporkan toko/partner BPU ke Modul M3 (Publik / M3-US4)',
    description:
      'Meneruskan laporan pembeli terhadap toko/partner terverifikasi ke POST /api/m3/v1/partners/{id}/reports tanpa login. Satu perangkat maksimal 1 laporan per toko per hari (409 REPORT_DUPLICATE).',
  })
  @ApiParam({ name: 'id', type: String, example: '1', description: 'ID integer partner dari Modul M3' })
  @ApiCreatedResponse({ description: 'Laporan pembeli berhasil diterima oleh Modul M3' })
  async reportPartner(
    @Param('id') id: string,
    @Body() dto: ReportPartnerDto,
    @Headers('user-agent') userAgent?: string,
    @Headers('x-forwarded-for') forwardedFor?: string,
    @Ip() ip?: string,
  ) {
    return this.catalogService.reportPartner(id, dto, {
      userAgent,
      forwardedFor: forwardedFor || ip,
    });
  }

  @Public()
  @Get('filters')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Daftar opsi filter katalog (M5-US5)',
    description:
      'Mengembalikan daftar kategori/tipe, unit usaha aktif, dan rentang harga secara dinamis untuk dropdown filter UI customer',
  })
  @ApiOkResponse({ description: 'Opsi filter katalog berhasil diambil' })
  async getFilters() {
    return this.catalogService.getFilters();
  }

  @Public()
  @Get('products')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Pencarian & filter katalog produk/jasa (M5-US5)',
    description:
      'Menyaring katalog berdasarkan kata kunci (q), kategori/tipe (category/type), unit usaha (unit_usaha_id), partner (partner_id), rentang harga (min_price/max_price), pengurutan (sort), dan pagination',
  })
  async getProducts(@Query() query: CatalogQueryDto) {
    return this.catalogService.getProducts(query);
  }

  @Public()
  @Get('products/:id')
  @Header('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60')
  @ApiOperation({
    summary: 'Detail produk/jasa katalog',
    description: 'Mengambil detail satu produk/jasa untuk ditampilkan ke customer',
  })
  @ApiParam({ name: 'id', type: String, example: '91180a0e-7b74-4178-9c3b-2f8a63a16a52' })
  async getProductById(@Param('id') id: string) {
    return this.catalogService.getProductById(id);
  }
}


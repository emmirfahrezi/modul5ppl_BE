import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export const PARTNER_REPORT_CATEGORIES = [
  { value: 'pesanan_tidak_dikirim', label: 'Pesanan tidak dikirim' },
  { value: 'produk_tidak_sesuai', label: 'Produk tidak sesuai deskripsi' },
  { value: 'produk_dilarang', label: 'Produk dilarang' },
  { value: 'penipuan', label: 'Penipuan' },
  { value: 'toko_tidak_bisa_dihubungi', label: 'Toko tidak bisa dihubungi' },
  { value: 'informasi_palsu', label: 'Informasi toko palsu' },
  { value: 'lainnya', label: 'Lainnya' },
] as const;

export const PARTNER_REPORT_CATEGORY_VALUES = PARTNER_REPORT_CATEGORIES.map((c) => c.value);

export type PartnerReportCategory = (typeof PARTNER_REPORT_CATEGORY_VALUES)[number];

export class ReportPartnerDto {
  @ApiProperty({
    description: 'Kategori laporan pembeli (sesuai kontrak ReportCategory Modul M3)',
    enum: PARTNER_REPORT_CATEGORY_VALUES,
    example: 'pesanan_tidak_dikirim',
  })
  @IsNotEmpty({ message: 'Pilih kategori laporan.' })
  @IsIn(PARTNER_REPORT_CATEGORY_VALUES, {
    message: 'Kategori laporan tidak dikenal.',
  })
  kategori: PartnerReportCategory;

  @ApiPropertyOptional({
    description: 'Keterangan tambahan (wajib diisi jika kategori = lainnya, maksimal 500 karakter)',
    example: null,
    nullable: true,
    maxLength: 500,
  })
  @ValidateIf((o) => o.kategori === 'lainnya')
  @IsNotEmpty({ message: 'Keterangan wajib diisi untuk kategori lainnya.' })
  @IsOptional()
  @IsString({ message: 'Keterangan harus berupa teks.' })
  @MaxLength(500, { message: 'Keterangan maksimal 500 karakter.' })
  keterangan?: string | null;
}

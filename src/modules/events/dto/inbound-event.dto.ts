import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class InboundEventDto {
  @ApiProperty({
    description: 'UUID unik untuk setiap event (idempotency)',
    example: '8f3a1b2c-0d4a-4f7b-9a51-1e2c3d4f5a6b',
  })
  @IsNotEmpty({ message: 'event_id wajib diisi' })
  @IsString({ message: 'event_id harus berupa string/UUID' })
  event_id: string;

  @ApiProperty({
    description:
      'Format data.kejadian huruf kecil lampau (contoh M3: partner.approved, partner.suspended, partner.activated)',
    example: 'partner.suspended',
  })
  @IsNotEmpty({ message: 'event_type wajib diisi' })
  @IsString()
  event_type: string;

  @ApiProperty({
    description: 'Modul pengirim event',
    example: 'M3',
  })
  @IsNotEmpty({ message: 'source_module wajib diisi' })
  @IsString()
  source_module: string;

  @ApiProperty({
    description: 'Waktu kejadian di modul pengirim (ISO 8601 dengan timezone)',
    example: '2026-12-08T10:30:00+07:00',
  })
  @IsNotEmpty({ message: 'occurred_at wajib diisi' })
  @IsString()
  occurred_at: string;

  @ApiPropertyOptional({
    description: 'Peran penerima notifikasi spesifik atau null',
    example: null,
  })
  @IsOptional()
  recipient_role?: string | null;

  @ApiProperty({
    description: 'Data payload event',
    example: {
      partner_id: 12,
      user_id: 41,
      unit_usaha_id: 1,
      name: 'Toko Roti Barokah',
      category: 'Produk',
      status: 'ditangguhkan',
    },
  })
  @IsNotEmpty({ message: 'payload wajib diisi' })
  payload: any;
}

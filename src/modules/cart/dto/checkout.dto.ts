import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Transform } from 'class-transformer';

export class CheckoutDto {
  @ApiPropertyOptional({
    description: 'ID Partner Produk tujuan di Modul M4 (otomatis diambil dari produk di keranjang jika dikosongkan)',
    example: '12',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined && value !== null ? String(value) : undefined))
  @IsString({ message: 'partner_id harus berupa teks' })
  partner_id?: string;

  @ApiPropertyOptional({
    description: 'Nama lengkap customer guest yang melakukan checkout',
    example: 'Andi Wijaya',
  })
  @IsOptional()
  @IsString({ message: 'customer_name harus berupa teks' })
  customer_name?: string;

  @ApiPropertyOptional({
    description: 'Nomor telepon / WhatsApp customer untuk pengiriman invoice & kode lacak',
    example: '+6281234567890',
  })
  @IsOptional()
  @IsString({ message: 'customer_phone harus berupa teks' })
  customer_phone?: string;

  @ApiPropertyOptional({
    description: 'Alamat pengiriman atau catatan pengambilan pesanan',
    example: 'Jl. Setiabudhi No. 193, Bandung',
  })
  @IsOptional()
  @IsString({ message: 'shipping_address harus berupa teks' })
  shipping_address?: string;

  @ApiPropertyOptional({ description: 'Sumber pesanan', example: 'website', default: 'website' })
  @IsOptional()
  @IsString()
  source?: string = 'website';
}



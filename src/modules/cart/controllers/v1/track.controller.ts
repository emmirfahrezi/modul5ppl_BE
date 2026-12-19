import { Controller, Get, Post, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags, ApiOkResponse, ApiCreatedResponse } from '@nestjs/swagger';
import { Public } from '../../../../common/decorators/public.decorator';
import { CartService } from '../../cart.service';

@ApiTags('Tracking & Payment (M4)')
@Controller({
  path: 'track',
  version: '1',
})
export class TrackController {
  constructor(private readonly cartService: CartService) {}

  @Public()
  @Get(':kode')
  @ApiOperation({
    summary: 'Lacak status tagihan & pesanan by kode 8 digit (Guest M5 -> M4)',
    description:
      'Meneruskan permintaan pelacakan ke GET /api/m4/v1/track/{kode} menggunakan X-Service-Key sehingga customer guest dapat melacak pesanan tanpa login.',
  })
  @ApiParam({ name: 'kode', type: String, example: '12345678', description: 'Kode lacak 8 digit angka dari hasil checkout' })
  @ApiOkResponse({ description: 'Status tracking invoice dan order ditemukan' })
  async trackByCode(@Param('kode') kode: string) {
    return this.cartService.trackByCode(kode);
  }

  @Public()
  @Post(':kode/payments')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Buat sesi pembayaran Midtrans Snap via kode lacak 8 digit (Guest M5 -> M4)',
    description:
      'Meneruskan permintaan ke POST /api/m4/v1/track/{kode}/payments menggunakan X-Service-Key dan mengembalikan snap_token serta redirect_url Midtrans Sandbox ke FE M5.',
  })
  @ApiParam({ name: 'kode', type: String, example: '12345678', description: 'Kode lacak 8 digit angka dari hasil checkout' })
  @ApiCreatedResponse({ description: 'Sesi pembayaran Midtrans Snap berhasil dibuat (snap_token & redirect_url)' })
  async createPayment(@Param('kode') kode: string) {
    return this.cartService.createPaymentByTrackingCode(kode);
  }
}

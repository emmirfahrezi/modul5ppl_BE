import { Controller, Post, Body, HttpCode, HttpStatus, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiHeader,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiSecurity,
} from '@nestjs/swagger';
import { Public } from '../../../../common/decorators/public.decorator';
import { EventsService } from '../../events.service';
import { InboundEventDto } from '../../dto/inbound-event.dto';
import { ServiceKeyGuard } from '../../guards/service-key.guard';

@ApiTags('Events')
@Controller({
  path: 'events',
  version: '1',
})
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Public()
  @UseGuards(ServiceKeyGuard)
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiSecurity('serviceKey')
  @ApiOperation({
    summary: 'Menerima event antarmodul (Bab 5 & Integrasi Penangguhan Partner M3)',
    description:
      'Endpoint penerima event antarmodul dengan validasi header X-Service-Key (401 jika tidak valid), jaminan idempotensi event_id (200 jika duplikat), dan pemrosesan event partner.approved, partner.suspended, serta partner.activated dari Modul M3.',
  })
  @ApiHeader({
    name: 'X-Service-Key',
    description: 'Kunci modul pengirim event (wajib valid; jika salah dibalas 401)',
    required: true,
  })
  @ApiOkResponse({ description: 'Event berhasil diterima oleh modul penerima (idempotent)' })
  @ApiUnauthorizedResponse({ description: 'Header X-Service-Key tidak ditemukan atau tidak valid' })
  async handleEvent(@Body() dto: InboundEventDto) {
    return this.eventsService.handleEvent(dto);
  }
}

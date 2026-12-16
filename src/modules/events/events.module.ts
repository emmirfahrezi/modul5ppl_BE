import { Module } from '@nestjs/common';
import { EventsController } from './controllers/v1/events.controller';
import { EventsService } from './events.service';
import { ServiceKeyGuard } from './guards/service-key.guard';

@Module({
  controllers: [EventsController],
  providers: [EventsService, ServiceKeyGuard],
  exports: [EventsService],
})
export class EventsModule {}

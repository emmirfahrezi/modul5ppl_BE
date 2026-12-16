import { Module, Global } from '@nestjs/common';
import { M2Service } from './m2.service';
import { M3Service } from './m3.service';
import { M4Service } from './m4.service';
import { PartnerVisibilityService } from './partner-visibility.service';

@Global()
@Module({
  providers: [PartnerVisibilityService, M2Service, M3Service, M4Service],
  exports: [PartnerVisibilityService, M2Service, M3Service, M4Service],
})
export class IntegrationsModule {}


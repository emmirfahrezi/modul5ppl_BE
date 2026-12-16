import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { BusinessException } from '../../../common/exceptions/business.exception';

@Injectable()
export class ServiceKeyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const rawHeader = request.headers?.['x-service-key'];
    const providedKey = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!providedKey || typeof providedKey !== 'string' || providedKey.trim() === '') {
      throw new BusinessException(
        'INVALID_SERVICE_KEY',
        'Header X-Service-Key tidak ditemukan',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const configuredSources = [
      this.configService.get<string>('M3_EVENT_SERVICE_KEY') || '',
      this.configService.get<string>('M5_SERVICE_KEY') || '',
    ];

    const validKeys = configuredSources
      .flatMap((raw) => raw.split(','))
      .map((key) => key.trim())
      .filter((key) => key.length > 0);

    if (validKeys.length === 0) {
      validKeys.push('araya-m5-service-key-2026');
    }

    const isMatched = validKeys.some((validKey) => this.safeCompare(providedKey.trim(), validKey));

    if (!isMatched) {
      throw new BusinessException(
        'INVALID_SERVICE_KEY',
        'Header X-Service-Key tidak valid',
        HttpStatus.UNAUTHORIZED,
      );
    }

    return true;
  }

  private safeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }
}

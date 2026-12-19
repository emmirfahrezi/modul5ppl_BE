import { Module } from '@nestjs/common';
import { CartController } from './controllers/v1/cart.controller';
import { TrackController } from './controllers/v1/track.controller';
import { CartService } from './cart.service';

@Module({
  controllers: [CartController, TrackController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}


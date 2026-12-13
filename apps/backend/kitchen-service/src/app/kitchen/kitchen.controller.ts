import {
  Get,
  Body,
  Post,
  Param,
  HttpCode,
  UseGuards,
  Controller,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';

import { JwtAuthGuard, Roles, RolesGuard } from '@restaurant/backend-auth';
import { UserRole } from '@restaurant/shared-api-types';

import {
  AdvanceKitchenOrderRequestDto,
  KitchenOrderResponseDto,
} from './kitchen.dto';
import { KitchenService } from './kitchen.service';

@Controller('kitchen/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles([UserRole.Admin])
export class KitchenController {
  constructor(private readonly kitchen: KitchenService) {}

  @Get()
  list(): Promise<KitchenOrderResponseDto[]> {
    return this.kitchen.list();
  }

  @Post(':id/advance')
  @HttpCode(HttpStatus.ACCEPTED)
  advance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdvanceKitchenOrderRequestDto,
  ): Promise<void> {
    return this.kitchen.advance(id, body.from);
  }
}

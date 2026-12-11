import { Module } from '@nestjs/common';
import { N8nHookController, N8nHookService } from './n8n-hook.service';

@Module({ controllers: [N8nHookController], providers: [N8nHookService], exports: [N8nHookService] })
export class N8nModule {}

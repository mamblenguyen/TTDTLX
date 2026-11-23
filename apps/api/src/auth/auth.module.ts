import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService, jwtSecret } from './auth.service';
import { PasswordResetController, PasswordResetService } from './password-reset.service';

// Không cho chạy production với khóa mặc định (ai cũng biết) – JWT_SECRET phải được đặt trong .env.
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) throw new Error('Thiếu JWT_SECRET trong môi trường production.');

@Global()
@Module({
  imports: [JwtModule.register({ global: true, secret: jwtSecret(), signOptions: { expiresIn: '12h' } })],
  controllers: [AuthController, PasswordResetController],
  providers: [AuthService, PasswordResetService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthService],
})
export class AuthModule {}

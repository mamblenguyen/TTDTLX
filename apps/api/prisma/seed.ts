import '../src/env';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/auth.service';

const prisma = new PrismaClient();

async function main() {
  const username = process.env.SEED_ADMIN_USER || 'admin';
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 8) throw new Error('Đặt SEED_ADMIN_PASSWORD (>= 8 ký tự) trước khi chạy seed.');
  if (await prisma.account.findUnique({ where: { username } })) return console.log('Tài khoản đã tồn tại, bỏ qua.');
  const staff = await prisma.staff.create({ data: { fullName: 'Quản trị viên', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username, passwordHash: hashPassword(password), role: 'admin', entityId: staff.id } });
  console.log(`Đã tạo quản trị viên "${username}".`);
}
main().finally(() => prisma.$disconnect());

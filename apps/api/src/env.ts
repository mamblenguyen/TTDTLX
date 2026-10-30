import { config } from 'dotenv';
import { resolve } from 'path';

// Nạp .env ở gốc dự án (apps/api/src hoặc apps/api/dist → lên 3 cấp), không ghi đè biến đã có sẵn trong môi trường.
config({ path: resolve(__dirname, '../../../.env') });

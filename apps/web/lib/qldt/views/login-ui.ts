/**
 * Class Tailwind dùng chung cho các trang công khai (đăng nhập, quên mật khẩu, xác nhận qua liên kết).
 * Giá trị theo px (không dùng thang rem) để giữ đúng kích thước cũ bất kể cỡ chữ gốc của trang.
 */
export const L = {
  wrap: 'flex min-h-screen items-center justify-center bg-[#0d2b6b]',
  card: 'w-full max-w-[380px] rounded-[14px] bg-white px-[32px] py-[36px] shadow-[0_20px_60px_rgba(0,0,0,.25)]',
  logo: 'mx-auto mb-[10px] block h-[84px] w-[84px] object-contain',
  title: 'm-0 mb-[4px] text-center text-[20px] font-semibold text-[#0d2b6b]',
  subtitle: 'm-0 mb-[24px] text-center text-[13px] text-[#888]',
  submit: 'mt-[6px] w-full cursor-pointer rounded-[8px] border-none bg-[#0d2b6b] p-[12px] text-[15px] font-bold text-white hover:brightness-[1.18]',
  error: 'mb-[16px] rounded-[8px] bg-[#fbe7e7] px-[14px] py-[10px] text-[13px] text-[#b32d2e]',
  ok: 'mb-[16px] rounded-[8px] bg-[#e6f5ec] px-[14px] py-[10px] text-[14px] text-[#116a39]',
  remember: 'mb-[14px] mt-[4px] flex items-start gap-[8px] text-[14px] leading-[1.4] text-[#334155] [&_input]:mt-[3px] [&_input]:h-[18px] [&_input]:w-[18px]',
  help: 'm-0 mt-[16px] text-center text-[14px] leading-[1.6] text-[#475569] [&_a]:font-bold [&_a]:text-[#0d2b6b]',
} as const;

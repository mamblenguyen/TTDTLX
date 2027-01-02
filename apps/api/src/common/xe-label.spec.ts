import { xeLabel } from './xe-label';

describe('xeLabel', () => {
  it('ghép biển số và tên thường gọi', () => expect(xeLabel({ plateNumber: '65C-186.65', name: ' Xe tải Jac ' })).toBe('65C-186.65 · Xe tải Jac'));
  it('chưa có tên hoặc tên trùng biển số thì chỉ ghi biển số', () => {
    expect(xeLabel({ plateNumber: '65C-186.65', name: null })).toBe('65C-186.65');
    expect(xeLabel({ plateNumber: '65C-186.65', name: '65c-186.65' })).toBe('65C-186.65');
  });
  it('chưa có xe', () => expect(xeLabel(null)).toBe(''));
});

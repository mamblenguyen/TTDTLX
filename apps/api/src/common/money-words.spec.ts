import { moneyToWords } from './money-words';

describe('moneyToWords', () => {
  it.each([
    [1030000, 'Một triệu không trăm ba mươi nghìn đồng'],
    [15500000, 'Mười lăm triệu năm trăm nghìn đồng'],
    [1005000, 'Một triệu không trăm lẻ năm nghìn đồng'],
    [105, 'Một trăm lẻ năm đồng'],
    [1000000000, 'Một tỷ đồng'],
    [0, 'Không đồng'],
    [21, 'Hai mươi mốt đồng'],
    [24, 'Hai mươi tư đồng'],
    [25, 'Hai mươi lăm đồng'],
    [15, 'Mười lăm đồng'],
    [10, 'Mười đồng'],
    [1000, 'Một nghìn đồng'],
    [2001000, 'Hai triệu không trăm lẻ một nghìn đồng'],
    [3500000, 'Ba triệu năm trăm nghìn đồng'],
    [12345678, 'Mười hai triệu ba trăm bốn mươi lăm nghìn sáu trăm bảy mươi tám đồng'],
    [1000001, 'Một triệu không trăm lẻ một đồng'],
  ])('%i', (n, w) => expect(moneyToWords(n)).toBe(w));
});
